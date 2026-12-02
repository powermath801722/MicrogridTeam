import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div>
      <h1>Page not found</h1>
      <p>That address does not match a page in this app.</p>
      <p>
        <Link to="/">Go to the home page</Link> or see the <Link to="/resources">Resources</Link>.
      </p>
    </div>
  );
}
