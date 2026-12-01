// PLACEHOLDER app shell (systems-architect scaffold). Owner: frontend-engineer.
// Replace freely; keep the default export `App` (rendered inside <BrowserRouter> by main.jsx).
import { Link, Route, Routes } from 'react-router-dom';

function Placeholder({ title }) {
  return (
    <main>
      <h1>{title}</h1>
      <p>Microgrid Feasibility Studio v1 scaffold. Pages are built in the next wave.</p>
    </main>
  );
}

export default function App() {
  return (
    <>
      <header>
        <nav aria-label="Main">
          <Link to="/">Microgrid Feasibility Studio</Link> <Link to="/resources">Resources</Link>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<Placeholder title="Microgrid Feasibility Studio" />} />
        <Route path="/resources" element={<Placeholder title="Resources" />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Routes>
    </>
  );
}
