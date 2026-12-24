import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

type FieldText = {
  label: string
  /** Toolbars have no room for a visible label; the name then goes on the control itself. */
  labelHidden?: boolean
  hint?: ReactNode
  error?: string
}

function describe(id: string, { label, labelHidden, hint, error }: FieldText) {
  return {
    id,
    'aria-label': labelHidden ? label : undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined,
  }
}

function FieldFrame({ id, label, labelHidden, hint, error, className, children }: FieldText & {
  id: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('gn-field', className)}>
      {!labelHidden && <label htmlFor={id}>{label}</label>}
      {children}
      {hint && <p id={id + '-hint'} className="gn-field-hint">{hint}</p>}
      {error && <p id={id + '-error'} role="alert" className="gn-field-error">{error}</p>}
    </div>
  )
}

type TextFieldProps = FieldText & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
}

export function TextField({ label, labelHidden, hint, error, className, type = 'text', onChange, ...input }: TextFieldProps) {
  const id = useId()
  const text = { label, labelHidden, hint, error }
  return (
    <FieldFrame id={id} {...text} className={className}>
      <input {...describe(id, text)} {...input} type={type} className="gn-field-control"
        onChange={(event) => onChange(event.target.value)} />
    </FieldFrame>
  )
}

type TextAreaFieldProps = FieldText & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
}

export function TextAreaField({ label, labelHidden, hint, error, className, rows = 3, onChange, ...area }: TextAreaFieldProps) {
  const id = useId()
  const text = { label, labelHidden, hint, error }
  return (
    <FieldFrame id={id} {...text} className={className}>
      <textarea {...describe(id, text)} {...area} rows={rows} className="gn-field-control gn-field-area"
        onChange={(event) => onChange(event.target.value)} />
    </FieldFrame>
  )
}

type SelectFieldProps<T extends string> = FieldText & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'onChange' | 'size'> & {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
  size?: 'sm' | 'md'
}

export function SelectField<T extends string>({
  label, labelHidden, hint, error, className, options, onChange, size = 'md', ...select
}: SelectFieldProps<T>) {
  const id = useId()
  const text = { label, labelHidden, hint, error }
  return (
    <FieldFrame id={id} {...text} className={className}>
      <select {...select} {...describe(id, text)} data-size={size} className="gn-select"
        onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </FieldFrame>
  )
}
