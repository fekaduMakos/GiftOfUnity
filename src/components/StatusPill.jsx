export default function StatusPill({ status }) {
  const label = (status || 'unknown').replaceAll('_', ' ');
  return <span className={`status status-${status || 'unknown'}`}>{label}</span>;
}
