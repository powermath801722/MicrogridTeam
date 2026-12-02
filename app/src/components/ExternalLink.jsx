// Every external link opens in a new tab with rel="noopener noreferrer" (REQ-RES-01).
export default function ExternalLink({ href, children, ...rest }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
      <span className="mg-visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
