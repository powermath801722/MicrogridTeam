// App shell (owner: frontend-engineer; ADR 0002 section 6). Rendered inside <BrowserRouter> by main.jsx.
// Routes: / /study /results /proposal /ask /resources and * (not found).
import { Route, Routes } from 'react-router-dom';
import { AppStateProvider } from './components/AppState.jsx';
import Layout from './components/Layout.jsx';
import { defaultServices } from './components/services.js';
import Home from './pages/Home.jsx';
import Study from './pages/Study.jsx';
import Results from './pages/Results.jsx';
import ProposalPage from './pages/ProposalPage.jsx';
import Ask from './pages/Ask.jsx';
import Resources from './pages/Resources.jsx';
import NotFound from './pages/NotFound.jsx';
import './components/app.css';

export default function App({ services = defaultServices, initialState }) {
  return (
    <AppStateProvider services={services} initialState={initialState}>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/study" element={<Study />} />
          <Route path="/results" element={<Results />} />
          <Route path="/proposal" element={<ProposalPage />} />
          <Route path="/ask" element={<Ask />} />
          <Route path="/resources" element={<Resources />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Layout>
    </AppStateProvider>
  );
}
