-- =====================================================================
-- Camino Col · Migración 0020: op pago.cobrar (T-M1-21, CAM-116, D-027)
-- =====================================================================
-- Solo hacia adelante. Registra un cobro de un pedido de venta (RF-PAG-01, RF-PAG-05). Solo con conexión (D-009).
-- Contrato en PLAN.md §4.3. No copia las validaciones de 0017, que acepta '-infinity' y NaN: reutiliza
-- pv_op_bloquear y pv_cobrado_neto (0019) y oc_fecha_hecho (0018). Orden de las validaciones:
--   pedido (DATOS_INVALIDOS / E_REF) -> id -> valor y medio -> fecha -> pagado_por -> estado (E_ESTADO) -> E_SOBREPAGO.
-- El estado se comprueba aquí: el mensaje de pagos_candado (0011) no lleva un código que aplicar_ops reconozca y
-- saldría como ERROR_INTERNO. pagos_candado y pagos_sobrepago (0017) aplican las mismas reglas por cualquier ruta.
-- La idempotencia la da aplicar_ops (sync_ops); pagos.op_id queda nulo (como 0008 a 0019).
-- SECURITY INVOKER (la RLS aplica). search_path como 0017. Sin grants: los cubren los default privileges de 0014.
-- =====================================================================

create or replace function op_pago_cobrar(p jsonb) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_pv     pedidos_venta;
  v_id     uuid;
  v_valor  numeric;
  v_medio  text := p ->> 'medio';
  v_ref    text := nullif(btrim(coalesce(p ->> 'referencia', '')), '');
  v_pagado uuid;
  v_fecha  timestamptz;
  v_neto   numeric;
begin
  -- 1) Pedido: falta o ilegible -> DATOS_INVALIDOS; inexistente o borrado -> E_REF. Queda bloqueado (for update).
  v_pv := pv_op_bloquear(p);

  -- 2) id del pago (vacío = ausente).
  begin
    v_id := coalesce(nullif(btrim(coalesce(p ->> 'id', '')), '')::uuid, gen_random_uuid());
  exception when others then
    raise exception 'DATOS_INVALIDOS: id del pago invalido';
  end;

  -- 3) valor y medio.
  if p ->> 'valor' is null then raise exception 'DATOS_INVALIDOS: el valor es obligatorio'; end if;
  begin
    v_valor := (p ->> 'valor')::numeric;
  exception when others then
    raise exception 'DATOS_INVALIDOS: el valor debe ser numerico';
  end;
  if v_valor in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) then   -- pasarían las comparaciones
    raise exception 'DATOS_INVALIDOS: el valor debe ser un numero finito';
  end if;
  if v_valor <= 0 then raise exception 'DATOS_INVALIDOS: el valor debe ser mayor que cero'; end if;
  if v_valor <> trunc(v_valor) then raise exception 'DATOS_INVALIDOS: el valor es en COP sin decimales'; end if;
  if v_medio is null or v_medio not in ('efectivo','nequi','daviplata','transferencia','tarjeta','otro') then
    raise exception 'DATOS_INVALIDOS: medio de pago invalido';
  end if;

  -- 4) fecha: solo AAAA-MM-DD (DATOS_INVALIDOS), hasta mañana (E_FECHA); sin fecha -> now().
  v_fecha := oc_fecha_hecho(p ->> 'fecha', 'el cobro');

  -- 5) pagado_por: socio que recibió el dinero (vacío = ausente).
  begin
    v_pagado := nullif(btrim(coalesce(p ->> 'pagado_por', '')), '')::uuid;
  exception when others then
    raise exception 'DATOS_INVALIDOS: pagado_por invalido';
  end;
  if v_pagado is not null then
    perform 1 from miembros where user_id = v_pagado;
    if not found then raise exception 'E_REF: el socio que recibio el dinero no existe'; end if;
  end if;

  -- 6) estado (RN-PAG-02).
  if v_pv.estado not in ('recibido', 'confirmado') then
    raise exception 'E_ESTADO: solo se cobra un pedido recibido o confirmado, no uno % (RN-PAG-02)', v_pv.estado;
  end if;

  -- 7) sobrepago (RN-PAG-02): lo cobrado neto no pasa del total.
  v_neto := pv_cobrado_neto(v_pv.id);
  if v_neto + v_valor > v_pv.total then
    raise exception 'E_SOBREPAGO: el cobro (%) supera el saldo del pedido (%)', v_valor, v_pv.total - v_neto;
  end if;

  insert into pagos (id, direccion, pedido_venta_id, medio, valor, fecha, referencia, pagado_por)
  values (v_id, 'cobro', v_pv.id, v_medio, v_valor, v_fecha, v_ref, v_pagado);

  return jsonb_build_object('pago_id', v_id, 'pedido_id', v_pv.id, 'valor', v_valor,
                            'cobrado_neto', v_neto + v_valor, 'saldo', v_pv.total - (v_neto + v_valor));
end $$;
insert into tipos_op (tipo, funcion) values ('pago.cobrar', 'op_pago_cobrar');
