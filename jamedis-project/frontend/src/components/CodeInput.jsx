// A big 6-digit code box used for email codes and authenticator codes.
export default function CodeInput({ id, value, onChange, label, autoFocus, length = 6 }) {
  return (
    <div>
      {label && <label htmlFor={id} className="label">{label}</label>}
      <input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        maxLength={length}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        placeholder={'0'.repeat(length)}
        className="input text-center text-2xl font-semibold tracking-[0.5em] tabular-nums"
      />
    </div>
  );
}
