-- =====================================================================
-- Camino Col · Migración 0018: ops posteriores de la orden de compra (T-M1-19, CAM-112, D-018)
-- =====================================================================
-- Solo hacia adelante. Tres ops sobre una orden que ya existe (`orden_compra.registrar`, 0008, la crea y puede
-- recibirla y pagarla en el mismo paso). Contratos en PLAN.md §4.3.
--   * orden_compra.recibir  (sin conexión, D-009): recepción parcial o total de una `pedida` o `recibida_parcial`.
--   * orden_compra.pagar    (sin conexión, D-009): pagos de una orden no cancelada ni de apertura, sin pasar del total.
--   * orden_compra.cancelar (requiere conexión): solo una `pedida`, con motivo; los pagos ya hechos no se tocan.
-- Las tres abren bloqueando la orden (`for update`) y leen lo ya recibido (`ordenes_compra_items.cantidad_recibida`)
-- y lo ya pagado (`pagos`, direccion = 'pago') después del bloqueo. Validan ANTES que los triggers de 0001, porque
-- los mensajes de estos no llevan código y saldrían como ERROR_INTERNO. Orden de las validaciones:
--   orden_id (DATOS_INVALIDOS) -> la orden existe (E_REF) -> estado (E_ESTADO) -> [apertura en pagar: E_PAGO]
--   -> campos (DATOS_INVALIDOS, E_FECHA, E_REF) -> E_VENCIMIENTO -> E_SOBRE_RECEPCION / E_PAGO por exceso.
-- La idempotencia la da aplicar_ops (sync_ops); las filas nuevas dejan op_id nulo (como 0009).
-- La validación de recepción y pago repite la de 0008/0012: deuda consciente, no se toca `registrar` aquí.
-- SECURITY INVOKER (la RLS aplica). search_path como 0008. Sin grants: los cubren los default privileges de 0014.
-- =====================================================================

-- Fecha del hecho (patrón de 0017): `AAAA-MM-DD` de Bogotá -> medianoche de Bogotá; sin fecha -> now().
create or replace function oc_fecha_hecho(p_texto text, p_que text) returns timestamptz
language plpgsql set search_path = public, extensions as $$
declare
  v_dia date;
  v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  if nullif(btrim(coalesce(p_texto, '')), '') is null then return now(); end if;
  begin
    -- Solo AAAA-MM-DD: el cast directo acepta '-infinity', 'epoch', 'yesterday', etc.
    if btrim(p_texto) !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'formato'; end if;
    v_dia := btrim(p_texto)::date;
  exception when others then
    raise exception 'DATOS_INVALIDOS: fecha invalida en % (use AAAA-MM-DD)', p_que;
  end;
  if v_dia > v_hoy + 1 then
    raise exception 'E_FECHA: la fecha de % no puede ser futura', p_que;
  end if;
  return v_dia::timestamp at time zone 'America/Bogota';
end $$;

-- ---------------------------------------------------------------------------------------------------
create or replace function op_orden_compra_recibir(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_id      uuid;
  v_oc      ordenes_compra;
  v_rec     jsonb := nullif(p -> 'recepcion', 'null'::jsonb);
  v_items   jsonb;
  v_fecha   timestamptz;
  v_it      jsonb;
  v_oi      uuid;
  v_cant    numeric;
  v_art     uuid;
  v_pedido  numeric;
  v_recibido numeric;
  v_suma    record;
  v_rec_id  uuid;
  i         int;
begin
  if nullif(p ->> 'orden_id', '') is null then raise exception 'DATOS_INVALIDOS: falta orden_id'; end if;
  v_id := (p ->> 'orden_id')::uuid;

  select * into v_oc from ordenes_compra where id = v_id and deleted_at is null for update;
  if not found then raise exception 'E_REF: la orden de compra no existe'; end if;
  if v_oc.estado not in ('pedida', 'recibida_parcial') then
    raise exception 'E_ESTADO: una orden % no se puede recibir', v_oc.estado;
  end if;

  if v_rec is null or jsonb_typeof(v_rec) <> 'object' or jsonb_typeof(v_rec -> 'items') is distinct from 'array'
     or jsonb_array_length(v_rec -> 'items') = 0 then
    raise exception 'DATOS_INVALIDOS: la recepcion necesita items';
  end if;
  v_items := v_rec -> 'items';
  v_fecha := oc_fecha_hecho(v_rec ->> 'fecha', 'la recepcion');

  for i in 0 .. jsonb_array_length(v_items) - 1 loop
    v_it := v_items -> i;
    if jsonb_typeof(v_it) <> 'object' then raise exception 'DATOS_INVALIDOS: la fila % de la recepcion esta mal formada', i; end if;
    v_cant := (v_it ->> 'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then
      raise exception 'DATOS_INVALIDOS: la cantidad recibida de la fila % debe ser mayor que cero', i;
    end if;
    if nullif(v_it ->> 'orden_item_id', '') is null then
      raise exception 'DATOS_INVALIDOS: la fila % de la recepcion no indica orden_item_id', i;
    end if;
    v_oi := (v_it ->> 'orden_item_id')::uuid;
    select articulo_id into v_art from ordenes_compra_items where id = v_oi and orden_id = v_id;
    if not found then
      raise exception 'E_REF: la fila % de la recepcion apunta a un item que no es de esta orden', i;
    end if;
    if (select controla_vencimiento from articulos where id = v_art)
       and nullif(v_it ->> 'fecha_vencimiento', '') is null then
      raise exception 'E_VENCIMIENTO: el articulo de la fila % exige fecha de vencimiento', i;
    end if;
  end loop;

  -- RN-COM-01: lo recibido antes más esta op no supera lo pedido (se suman las filas repetidas de un ítem)
  for v_suma in
    select (x ->> 'orden_item_id')::uuid as oi, sum((x ->> 'cantidad')::numeric) as c
      from jsonb_array_elements(v_items) x group by 1
  loop
    select cantidad, cantidad_recibida into v_pedido, v_recibido from ordenes_compra_items where id = v_suma.oi;
    if v_recibido + v_suma.c > v_pedido then
      raise exception 'E_SOBRE_RECEPCION: item % pedido %, recibido %, esta recepcion %', v_suma.oi, v_pedido, v_recibido, v_suma.c;
    end if;
  end loop;

  v_rec_id := coalesce(nullif(v_rec ->> 'id', '')::uuid, gen_random_uuid());
  insert into recepciones (id, orden_id, fecha, notas)
  values (v_rec_id, v_id, v_fecha, nullif(v_rec ->> 'notas', ''));
  for i in 0 .. jsonb_array_length(v_items) - 1 loop
    v_it := v_items -> i;
    insert into recepcion_items (id, recepcion_id, orden_item_id, cantidad, lote_codigo, fecha_vencimiento)
    values (coalesce(nullif(v_it ->> 'id', '')::uuid, gen_random_uuid()), v_rec_id, (v_it ->> 'orden_item_id')::uuid,
            (v_it ->> 'cantidad')::numeric, nullif(v_it ->> 'lote_codigo', ''), nullif(v_it ->> 'fecha_vencimiento', '')::date);
  end loop;

  return jsonb_build_object(
    'recepcion_id', v_rec_id,
    'estado', (select estado from ordenes_compra where id = v_id),
    'recibido', (select coalesce(jsonb_agg(jsonb_build_object('orden_item_id', id, 'cantidad_recibida', cantidad_recibida)
                                           order by id), '[]'::jsonb)
                   from ordenes_compra_items where orden_id = v_id));
end $$;

-- ---------------------------------------------------------------------------------------------------
create or replace function op_orden_compra_pagar(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_id      uuid;
  v_oc      ordenes_compra;
  v_pagos   jsonb := coalesce(nullif(p -> 'pagos', 'null'::jsonb), '[]'::jsonb);
  v_pg      jsonb;
  v_valor   numeric;
  v_nuevo   numeric := 0;
  v_ya      numeric;
  v_pagador uuid;
  v_pg_id   uuid;
  v_ids     uuid[] := '{}';
  i         int;
begin
  if nullif(p ->> 'orden_id', '') is null then raise exception 'DATOS_INVALIDOS: falta orden_id'; end if;
  v_id := (p ->> 'orden_id')::uuid;

  select * into v_oc from ordenes_compra where id = v_id and deleted_at is null for update;
  if not found then raise exception 'E_REF: la orden de compra no existe'; end if;
  if v_oc.estado = 'cancelada' then raise exception 'E_ESTADO: una orden cancelada no admite pagos'; end if;
  if v_oc.modalidad = 'apertura' then
    raise exception 'E_PAGO: una compra de apertura no admite pagos (RN-COM-04)';
  end if;

  if jsonb_typeof(v_pagos) <> 'array' or jsonb_array_length(v_pagos) = 0 then
    raise exception 'DATOS_INVALIDOS: pagos debe ser un arreglo con al menos un pago';
  end if;
  for i in 0 .. jsonb_array_length(v_pagos) - 1 loop
    v_pg := v_pagos -> i;
    if jsonb_typeof(v_pg) <> 'object' then raise exception 'DATOS_INVALIDOS: el pago % esta mal formado', i; end if;
    v_valor := (v_pg ->> 'valor')::numeric;
    if v_valor is null or v_valor <= 0 then
      raise exception 'DATOS_INVALIDOS: el valor del pago % debe ser mayor que cero', i;
    end if;
    if v_pg ->> 'medio' is null or v_pg ->> 'medio' not in ('efectivo','nequi','daviplata','transferencia','tarjeta','otro') then
      raise exception 'DATOS_INVALIDOS: medio de pago invalido en el pago %', i;
    end if;
    perform oc_fecha_hecho(v_pg ->> 'fecha', format('el pago %s', i));
    v_pagador := nullif(v_pg ->> 'pagado_por', '')::uuid;
    if v_pagador is not null then
      perform 1 from miembros where user_id = v_pagador;
      if not found then raise exception 'E_REF: el socio que pago no existe'; end if;
    end if;
    v_nuevo := v_nuevo + v_valor;
  end loop;

  select coalesce(sum(valor), 0) into v_ya from pagos where orden_compra_id = v_id and direccion = 'pago';
  if v_ya + v_nuevo > v_oc.total then
    raise exception 'E_PAGO: los pagos (% ya registrados + %) superan el total (%)', v_ya, v_nuevo, v_oc.total;
  end if;

  for i in 0 .. jsonb_array_length(v_pagos) - 1 loop
    v_pg := v_pagos -> i;
    v_pg_id := coalesce(nullif(v_pg ->> 'id', '')::uuid, gen_random_uuid());
    insert into pagos (id, direccion, orden_compra_id, medio, valor, fecha, referencia, pagado_por)
    values (v_pg_id, 'pago', v_id, v_pg ->> 'medio', (v_pg ->> 'valor')::numeric,
            oc_fecha_hecho(v_pg ->> 'fecha', 'el pago'), nullif(v_pg ->> 'referencia', ''),
            nullif(v_pg ->> 'pagado_por', '')::uuid);
    v_ids := v_ids || v_pg_id;
  end loop;

  return jsonb_build_object('pago_ids', to_jsonb(v_ids), 'pagado', v_ya + v_nuevo,
                            'saldo', v_oc.total - (v_ya + v_nuevo), 'estado', v_oc.estado);
end $$;

-- ---------------------------------------------------------------------------------------------------
create or replace function op_orden_compra_cancelar(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_id     uuid;
  v_oc     ordenes_compra;
  v_motivo text;
begin
  if nullif(p ->> 'orden_id', '') is null then raise exception 'DATOS_INVALIDOS: falta orden_id'; end if;
  v_id := (p ->> 'orden_id')::uuid;

  select * into v_oc from ordenes_compra where id = v_id and deleted_at is null for update;
  if not found then raise exception 'E_REF: la orden de compra no existe'; end if;
  if v_oc.estado <> 'pedida' then
    raise exception 'E_ESTADO: solo se cancela una orden pedida (estado actual: %)', v_oc.estado;
  end if;

  if jsonb_typeof(p -> 'motivo') is distinct from 'string' then
    raise exception 'DATOS_INVALIDOS: el motivo debe ser texto';
  end if;
  v_motivo := btrim(p ->> 'motivo');
  if v_motivo = '' then raise exception 'DATOS_INVALIDOS: cancelar exige motivo (RF-COM-08)'; end if;

  -- trg_oc_estado copia el motivo a eventos_estado y deja motivo_estado en nulo.
  update ordenes_compra set estado = 'cancelada', motivo_estado = v_motivo where id = v_id;

  return jsonb_build_object('orden_id', v_id, 'estado', 'cancelada');
end $$;

insert into tipos_op (tipo, funcion) values
  ('orden_compra.recibir',  'op_orden_compra_recibir'),
  ('orden_compra.pagar',    'op_orden_compra_pagar'),
  ('orden_compra.cancelar', 'op_orden_compra_cancelar');
