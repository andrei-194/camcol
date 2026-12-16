-- 0021 · T-M1-22 (CAM-117): el total del pedido de venta va en pesos enteros (RN-VEN-06, D-029).
-- Solo hacia adelante. Contrato: PLAN §4.3. Los cobros son en pesos enteros, así que un total con centavos
-- (14.999 con 5 % de descuento = 14.249,05) no se podía pagar completo ni finalizar.
-- `trg_pv_estado` (0001) y las dos ops de edición (0019) se copian íntegras: el único cambio es usar pv_total.

-- 1) Única expresión del total; la mitad sube.
create or replace function pv_total(subtotal numeric, descuento numeric, impuestos numeric, envio numeric)
returns numeric language sql immutable set search_path = public as $$
  select round(subtotal - descuento + impuestos + envio)
$$;

-- 2) pv_totales (0017): total redondeado. Un pedido ya cerrado conserva el suyo (pv_candado corre antes y no
--    vería el cambio). La regla E_TOTAL no cambia.
create or replace function trg_pv_totales() returns trigger language plpgsql set search_path = public as $$
declare v_neto numeric;
begin
  if tg_op = 'UPDATE' and old.estado in ('finalizado', 'devuelto', 'cancelado') then
    new.total := old.total;
    return new;
  end if;
  new.total := pv_total(new.subtotal, new.descuento_valor, new.impuestos, new.envio_cobrado);
  if tg_op = 'UPDATE' and new.total is distinct from old.total then
    select coalesce(sum(valor) filter (where direccion = 'cobro'), 0)
         - coalesce(sum(valor) filter (where direccion = 'reembolso'), 0)
      into v_neto from pagos where pedido_venta_id = new.id;
    if new.total < v_neto then
      raise exception 'E_TOTAL: el total (%) no puede quedar por debajo de lo cobrado neto (%) (RN-PAG-02)', new.total, v_neto;
    end if;
  end if;
  return new;
end $$;

-- 3) Cambios de estado: al finalizar compara con el total redondeado.
create or replace function trg_pv_estado() returns trigger language plpgsql set search_path = public as $$
declare r record; v_stock numeric; n int; v_total numeric; v_pagado numeric;
begin
  if new.estado = old.estado then return new; end if;
  if not pv_transicion_valida(old.estado, new.estado) then
    raise exception 'Transición no permitida: % -> %', old.estado, new.estado;
  end if;

  select count(*) into n from pedidos_venta_items where pedido_id = new.id;
  if new.estado = 'confirmado' and n = 0 then
    raise exception 'El pedido no tiene ítems';
  end if;

  if new.estado = 'finalizado' then
    -- Pago completo (RN-VEN-05). El total se calcula con los valores nuevos porque
    -- el trigger de totales corre después de este.
    v_total := pv_total(new.subtotal, new.descuento_valor, new.impuestos, new.envio_cobrado);
    select coalesce(sum(valor), 0) into v_pagado from pagos
     where pedido_venta_id = new.id and direccion = 'cobro';
    if v_pagado < v_total then
      raise exception 'El pedido no está pagado por completo: pagado %, total %', v_pagado, v_total;
    end if;
    -- Bloqueo por artículo (orden estable) y verificación de stock físico
    for r in select articulo_id, sum(cantidad) as q from pedidos_venta_items
              where pedido_id = new.id group by articulo_id order by articulo_id loop
      perform 1 from articulos where id = r.articulo_id for update;
      select coalesce(sum(cantidad),0) into v_stock from movimientos_inventario where articulo_id = r.articulo_id;
      if v_stock < r.q then
        raise exception 'Stock insuficiente para finalizar (articulo %): hay %, se requieren %',
          r.articulo_id, v_stock, r.q;
      end if;
    end loop;
    update pedidos_venta_items i set costo_unitario = a.costo_promedio
      from articulos a where i.pedido_id = new.id and a.id = i.articulo_id;
    insert into movimientos_inventario (articulo_id, tipo, cantidad, costo_unitario, pedido_venta_item_id)
      select i.articulo_id, 'venta', -i.cantidad, i.costo_unitario, i.id
        from pedidos_venta_items i where i.pedido_id = new.id;
    new.finalizado_en := now();

  elsif new.estado = 'devuelto' then
    insert into movimientos_inventario (articulo_id, tipo, cantidad, costo_unitario, pedido_venta_item_id, motivo)
      select i.articulo_id, 'devolucion_cliente', i.cantidad, i.costo_unitario, i.id, new.motivo_estado
        from pedidos_venta_items i where i.pedido_id = new.id;
  end if;

  insert into eventos_estado (entidad, entidad_id, estado_anterior, estado_nuevo, motivo)
    values ('pedido_venta', new.id, old.estado, new.estado, new.motivo_estado);
  new.motivo_estado := null;
  return new;
end $$;

-- 4) Ops de edición: la validación previa de E_TOTAL usa el mismo total que el trigger.
create or replace function op_pedido_venta_editar_items(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_pv      pedidos_venta;
  v_items   jsonb := p -> 'items';
  v_n       int;
  i         int;
  v_it      jsonb;
  v_ids     uuid[] := '{}';
  v_arts    uuid[] := '{}';
  v_cants   numeric[] := '{}';
  v_pcts    numeric[] := '{}';
  v_listas  numeric[] := '{}';
  v_unit    numeric[] := '{}';
  v_tasas   numeric[] := '{}';
  v_nuevo   boolean[] := '{}';      -- ítem que no existía o que cambió de artículo o cantidad
  v_id      uuid;
  v_art     uuid;
  v_cant    numeric;
  v_pct     numeric;
  v_lista   numeric;
  v_tasa    numeric;
  v_precio  numeric;
  v_env     numeric;
  v_viejo   pedidos_venta_items;
  v_otro    uuid;
  v_desc    numeric;
  v_sub     numeric := 0;
  v_imp     numeric := 0;
  v_total   numeric;
  v_neto    numeric;
  v_adv     jsonb := '[]'::jsonb;
  v_falta   numeric;
  v_hecho   uuid[] := '{}';
begin
  v_pv := pv_op_bloquear(p);
  if v_pv.estado not in ('recibido', 'confirmado') then
    raise exception 'E_ESTADO: no se editan los items de un pedido %', v_pv.estado;
  end if;

  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'DATOS_INVALIDOS: el pedido necesita al menos un item';
  end if;
  if p ? 'descuento_valor' then
    v_desc := (p ->> 'descuento_valor')::numeric;
    if v_desc is null or v_desc = 'NaN'::numeric or v_desc < 0 then
      raise exception 'DATOS_INVALIDOS: descuento_valor debe ser un numero >= 0';
    end if;
  else
    v_desc := v_pv.descuento_valor;
  end if;

  v_n := jsonb_array_length(v_items);
  for i in 0 .. v_n - 1 loop
    v_it := v_items -> i;
    if jsonb_typeof(v_it) <> 'object' then raise exception 'DATOS_INVALIDOS: item % mal formado', i; end if;
    v_art := (v_it ->> 'articulo_id')::uuid;
    -- La op calcula con lo que la columna guarda (cantidad a 3 decimales, descuento_pct a 2).
    v_cant := round((v_it ->> 'cantidad')::numeric, 3);
    v_pct := round(coalesce(nullif(v_it ->> 'descuento_pct', '')::numeric, 0), 2);
    if v_cant = 'NaN'::numeric or v_pct = 'NaN'::numeric then      -- NaN pasaría todas las comparaciones
      raise exception 'DATOS_INVALIDOS: el item % tiene un numero invalido', i;
    end if;
    if v_art is null or v_cant is null then raise exception 'DATOS_INVALIDOS: item % requiere articulo_id y cantidad', i; end if;
    if v_cant <= 0 then raise exception 'DATOS_INVALIDOS: la cantidad del item % debe ser mayor que cero', i; end if;
    if v_pct < 0 or v_pct > 100 then raise exception 'DATOS_INVALIDOS: el descuento del item % debe estar entre 0 y 100', i; end if;
    if v_art = any (v_arts) then raise exception 'DATOS_INVALIDOS: el articulo del item % esta repetido', i; end if;
    select tasa_impuesto into v_tasa from articulos where id = v_art and deleted_at is null;
    if not found then raise exception 'E_REF: el articulo del item % no existe', i; end if;

    v_id := nullif(v_it ->> 'id', '')::uuid;
    if v_id is not null and v_id = any (v_ids) then raise exception 'DATOS_INVALIDOS: el id del item % esta repetido', i; end if;
    v_viejo := null;
    if v_id is not null then
      select * into v_viejo from pedidos_venta_items where id = v_id;
      if found and v_viejo.pedido_id <> v_pv.id then raise exception 'E_REF: el item % pertenece a otro pedido', i; end if;
      if not found then v_viejo := null; end if;
    end if;

    if v_viejo.id is not null and v_viejo.articulo_id = v_art and v_viejo.cantidad = v_cant then
      v_lista := v_viejo.precio_lista;                       -- conserva el precio y la tasa con que se pactó
      v_tasa := v_viejo.tasa_impuesto;
      v_nuevo := v_nuevo || false;
    else
      v_lista := precio_para(v_art, v_pv.cliente_id, v_cant);
      if v_lista is null then
        raise exception 'E_PRECIO: el articulo del item % no tiene precio en la lista del cliente ni en la publica', i;
      end if;
      v_nuevo := v_nuevo || true;
    end if;
    v_precio := round(v_lista * (1 - v_pct / 100), 2);

    v_env := nullif(v_it ->> 'precio_unitario', '')::numeric;
    if v_nuevo[i + 1] and v_env is not null and abs(v_env - v_precio) > 0.01 then
      v_adv := v_adv || jsonb_build_object('codigo', 'PRECIO_CAMBIO', 'item', i, 'articulo_id', v_art,
        'campo', 'precio_unitario', 'precio_enviado', v_env, 'precio_actual', v_precio);
    end if;

    v_ids := v_ids || coalesce(v_id, gen_random_uuid());
    v_arts := v_arts || v_art;
    v_cants := v_cants || v_cant;
    v_pcts := v_pcts || v_pct;
    v_listas := v_listas || v_lista;
    v_unit := v_unit || v_precio;
    v_tasas := v_tasas || v_tasa;
    v_sub := v_sub + round(v_cant * v_precio, 2);
    v_imp := v_imp + round(v_cant * v_precio * v_tasa / 100, 2);
  end loop;

  -- Totales sobre el resultado final, antes de escribir (los triggers solo son la red de seguridad).
  if v_desc > v_sub then
    raise exception 'DATOS_INVALIDOS: el descuento (%) supera el subtotal (%)', v_desc, v_sub;
  end if;
  v_total := pv_total(v_sub, v_desc, v_imp, v_pv.envio_cobrado);
  v_neto := pv_cobrado_neto(v_pv.id);
  if v_total < v_neto then
    raise exception 'E_TOTAL: el total (%) no puede quedar por debajo de lo cobrado neto (%)', v_total, v_neto;
  end if;

  -- Escritura: el descuento primero si baja (el total solo sube) y al final si sube; ítems: insertar, actualizar (una sentencia), borrar.
  if v_desc < v_pv.descuento_valor then
    update pedidos_venta set descuento_valor = v_desc where id = v_pv.id;
  end if;
  for i in 1 .. v_n loop
    if not exists (select 1 from pedidos_venta_items where id = v_ids[i]) then
      insert into pedidos_venta_items (id, pedido_id, articulo_id, cantidad, precio_lista, descuento_pct, precio_unitario, tasa_impuesto)
      values (v_ids[i], v_pv.id, v_arts[i], v_cants[i], v_listas[i], v_pcts[i], v_unit[i], v_tasas[i]);
    end if;
  end loop;
  -- Un solo UPDATE: los triggers AFTER ROW (pvi_recalc, pv_totales) corren al terminar la sentencia, con el estado
  -- final, así que ninguna actualización intermedia baja el total por debajo de lo cobrado.
  update pedidos_venta_items i
     set articulo_id = t.art, cantidad = t.cant, precio_lista = t.lista, descuento_pct = t.pct,
         precio_unitario = t.unit, tasa_impuesto = t.tasa
    from unnest(v_ids, v_arts, v_cants, v_pcts, v_listas, v_unit, v_tasas) as t(id, art, cant, pct, lista, unit, tasa)
   where i.id = t.id and i.pedido_id = v_pv.id;
  delete from pedidos_venta_items where pedido_id = v_pv.id and id <> all (v_ids);
  if v_desc > v_pv.descuento_valor then
    update pedidos_venta set descuento_valor = v_desc where id = v_pv.id;
  end if;

  -- Advertencia de stock (no es error): artículos nuevos o cambiados con faltante.
  for i in 1 .. v_n loop
    if v_nuevo[i] and not (v_arts[i] = any (v_hecho)) then
      v_hecho := v_hecho || v_arts[i];
      select faltante into v_falta from v_stock where articulo_id = v_arts[i];
      if coalesce(v_falta, 0) > 0 then
        v_adv := v_adv || jsonb_build_object('codigo', 'STOCK', 'articulo_id', v_arts[i], 'faltante', v_falta);
      end if;
    end if;
  end loop;

  select * into v_pv from pedidos_venta where id = v_pv.id;
  return jsonb_build_object('pedido_id', v_pv.id, 'subtotal', v_pv.subtotal, 'impuestos', v_pv.impuestos,
                            'total', v_pv.total, 'item_ids', to_jsonb(v_ids), 'advertencias', v_adv);
end $$;

create or replace function op_pedido_venta_editar_envio(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_pv      pedidos_venta;
  h_transp  boolean := p ? 'transportadora';
  h_guia    boolean := p ? 'guia';
  h_tipo    boolean := p ? 'entrega_tipo';
  h_costo   boolean := p ? 'envio_costo';
  h_cobr    boolean := p ? 'envio_cobrado';
  v_transp  text;
  v_guia    text;
  v_tipo    text;
  v_costo   numeric;
  v_cobr    numeric;
  v_total   numeric;
  v_neto    numeric;
begin
  v_pv := pv_op_bloquear(p);
  if not (h_transp or h_guia or h_tipo or h_costo or h_cobr) then
    raise exception 'DATOS_INVALIDOS: no hay ningun campo de envio que cambiar';
  end if;

  -- Estado antes que los valores, y por presencia de la clave (no por su valor).
  if v_pv.estado in ('cancelado', 'devuelto') then
    raise exception 'E_ESTADO: un pedido % no se edita', v_pv.estado;
  end if;
  if v_pv.estado = 'finalizado' and (h_tipo or h_costo or h_cobr) then
    raise exception 'E_ESTADO: en un pedido finalizado solo se completan transportadora y guia';
  end if;

  if h_transp then v_transp := nullif(btrim(coalesce(p ->> 'transportadora', '')), ''); end if;
  if h_guia then v_guia := nullif(btrim(coalesce(p ->> 'guia', '')), ''); end if;
  if h_tipo then
    v_tipo := p ->> 'entrega_tipo';
    if v_tipo is null or v_tipo not in ('transportadora', 'propia', 'recoge') then
      raise exception 'DATOS_INVALIDOS: tipo de entrega desconocido: %', coalesce(v_tipo, '(nulo)');
    end if;
  end if;
  if h_costo then
    v_costo := (p ->> 'envio_costo')::numeric;
    if v_costo is null or v_costo = 'NaN'::numeric or v_costo < 0 then raise exception 'DATOS_INVALIDOS: envio_costo debe ser un numero >= 0'; end if;
  end if;
  if h_cobr then
    v_cobr := (p ->> 'envio_cobrado')::numeric;
    if v_cobr is null or v_cobr = 'NaN'::numeric or v_cobr < 0 then raise exception 'DATOS_INVALIDOS: envio_cobrado debe ser un numero >= 0'; end if;
    v_total := pv_total(v_pv.subtotal, v_pv.descuento_valor, v_pv.impuestos, v_cobr);
    v_neto := pv_cobrado_neto(v_pv.id);
    if v_total < v_neto then
      raise exception 'E_TOTAL: el total (%) no puede quedar por debajo de lo cobrado neto (%)', v_total, v_neto;
    end if;
  end if;

  update pedidos_venta
     set transportadora = case when h_transp then v_transp else transportadora end,
         guia = case when h_guia then v_guia else guia end,
         entrega_tipo = case when h_tipo then v_tipo else entrega_tipo end,
         envio_costo = case when h_costo then v_costo else envio_costo end,
         envio_cobrado = case when h_cobr then v_cobr else envio_cobrado end
   where id = v_pv.id
  returning * into v_pv;

  return jsonb_build_object('pedido_id', v_pv.id, 'transportadora', v_pv.transportadora, 'guia', v_pv.guia,
                            'entrega_tipo', v_pv.entrega_tipo, 'envio_costo', v_pv.envio_costo,
                            'envio_cobrado', v_pv.envio_cobrado, 'total', v_pv.total);
end $$;

-- 5) Pedidos abiertos que ya tenían centavos (el trigger calcula este mismo valor).
update pedidos_venta set total = round(total)
 where estado in ('recibido', 'confirmado') and total <> round(total);
