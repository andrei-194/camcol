import { useState, type Dispatch, type SetStateAction } from 'react'
import { esCliente, type ErroresForm, type FormTercero, type RolForm } from '../../application/terceros/terceros'
import { Aviso } from '../componentes/Aviso'
import { Boton } from '../componentes/Boton'
import { CampoTexto } from '../componentes/CampoTexto'

const ROLES: Array<{ valor: Exclude<RolForm, ''>; texto: string }> = [
  { valor: 'cliente', texto: 'Cliente' },
  { valor: 'proveedor', texto: 'Proveedor' },
  { valor: 'ambos', texto: 'Ambos' },
]

/**
 * Campos del formulario de un tercero, compartidos por el alta (`TerceroNuevo`) y la edición (`TerceroEditar`).
 * Con `alElegirFoto` muestra el campo de foto (solo el alta: la foto no se edita, RF-TER-06).
 */
export function CamposTercero({
  form,
  setForm,
  errores,
  alElegirFoto,
  nota,
}: {
  form: FormTercero
  setForm: Dispatch<SetStateAction<FormTercero>>
  errores: ErroresForm
  alElegirFoto?: (archivo: File | null) => void
  /** Aviso bajo la casilla de consentimiento (p. ej. «Los clientes solo se crean con conexión»). */
  nota?: string
}) {
  const [errorGps, setErrorGps] = useState<string | null>(null)
  const poner = <K extends keyof FormTercero>(k: K, v: FormTercero[K]) => setForm((f) => ({ ...f, [k]: v }))
  const campo = (k: Exclude<keyof FormTercero, 'rol' | 'consentimiento' | 'tipo_documento'>) => ({
    value: form[k],
    onChange: (e: { target: { value: string } }) => poner(k, e.target.value),
    error: errores[k],
  })

  function usarUbicacion() {
    setErrorGps(null)
    if (!navigator.geolocation) {
      setErrorGps('No pudimos obtener la ubicación. Escribe latitud y longitud a mano.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, latitud: String(p.coords.latitude), longitud: String(p.coords.longitude) })),
      () => setErrorGps('No pudimos obtener la ubicación. Escribe latitud y longitud a mano.'),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  return (
    <>
    <fieldset className="flex flex-col gap-2">
      <legend className="font-medium text-texto">Es</legend>
      <div className="flex gap-2">
        {ROLES.map((r) => (
          <label
            key={r.valor}
            className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-control border-2 px-2 font-semibold ${
              form.rol === r.valor ? 'border-acento bg-acento-suave text-acento' : 'border-borde-fuerte text-texto'
            }`}
          >
            <input
              type="radio"
              name="rol"
              className="size-5"
              checked={form.rol === r.valor}
              onChange={() => poner('rol', r.valor)}
            />
            {r.texto}
          </label>
        ))}
      </div>
      {errores.rol && (
        <p role="alert" className="text-pequeno font-medium text-peligro">
          {errores.rol}
        </p>
      )}
    </fieldset>

    <CampoTexto etiqueta="Nombre" autoComplete="off" {...campo('nombre')} />
    <CampoTexto etiqueta="Teléfono" type="tel" inputMode="tel" {...campo('telefono')} />

    <div className="flex gap-2">
      <label className="flex w-28 shrink-0 flex-col gap-1.5 font-medium text-texto">
        Tipo
        <select
          className="min-h-12 rounded-control border-2 border-borde-fuerte bg-tarjeta px-2 text-cuerpo font-normal"
          value={form.tipo_documento}
          onChange={(e) => poner('tipo_documento', e.target.value)}
        >
          {['CC', 'NIT', 'CE', 'PP', 'TI'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <div className="min-w-0 flex-1">
        <CampoTexto etiqueta="Documento" inputMode="numeric" {...campo('numero_documento')} />
      </div>
    </div>

    <CampoTexto etiqueta="Municipio" {...campo('municipio')} />
    <CampoTexto etiqueta="Vereda" {...campo('vereda')} />
    <CampoTexto etiqueta="Dirección" {...campo('direccion')} />

    <fieldset className="flex flex-col gap-3">
      <legend className="font-medium text-texto">Ubicación</legend>
      <Boton variante="secundario" onClick={usarUbicacion}>
        Usar mi ubicación
      </Boton>
      {errorGps && <Aviso tono="advertencia">{errorGps}</Aviso>}
      <div className="flex gap-2">
        <CampoTexto etiqueta="Latitud" inputMode="decimal" {...campo('latitud')} />
        <CampoTexto etiqueta="Longitud" inputMode="decimal" {...campo('longitud')} />
      </div>
    </fieldset>

    {(form.rol === 'proveedor' || form.rol === 'ambos') && (
      <CampoTexto etiqueta="Productos que ofrece" ayuda="Texto libre: panela, café, plátano…" {...campo('productos_ofrecidos')} />
    )}
    <CampoTexto etiqueta="Notas" {...campo('notas')} />
    {alElegirFoto && (
      <CampoTexto
        etiqueta="Foto (opcional)"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => alElegirFoto?.(e.target.files?.[0] ?? null)}
      />
    )}

    {esCliente(form.rol) && (
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-6 shrink-0"
            checked={form.consentimiento}
            onChange={(e) => poner('consentimiento', e.target.checked)}
            aria-invalid={errores.consentimiento ? true : undefined}
          />
          <span className="text-texto">El cliente autoriza el tratamiento de sus datos personales (Ley 1581).</span>
        </label>
        {errores.consentimiento && (
          <p role="alert" className="text-pequeno font-medium text-peligro">
            {errores.consentimiento}
          </p>
        )}
        {nota && <p className="text-pequeno text-texto-secundario">{nota}</p>}
      </div>
    )}
    </>
  )
}
