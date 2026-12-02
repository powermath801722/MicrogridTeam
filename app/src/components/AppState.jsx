import { createContext, useCallback, useContext, useMemo, useReducer } from 'react';
import { defaultServices } from './services.js';

// App-wide state: the last study (inputs + Result + optional sizing). In memory only (nothing is
// persisted); the Q&A page never reads or writes this state (REQ-ASK-01 AC3).
const initial = { site: null, design: null, assumptions: null, result: null, sizing: null, notice: null };

function reducer(state, action) {
  switch (action.type) {
    case 'study':
      return { ...state, ...action.study };
    case 'clear':
      return { ...initial };
    default:
      return state;
  }
}

const StateContext = createContext(null);
const ServicesContext = createContext(defaultServices);

export function AppStateProvider({ children, services = defaultServices, initialState }) {
  const [state, dispatch] = useReducer(reducer, { ...initial, ...(initialState || {}) });
  const setStudy = useCallback((study) => dispatch({ type: 'study', study }), []);
  const clearStudy = useCallback(() => dispatch({ type: 'clear' }), []);
  const value = useMemo(() => ({ ...state, setStudy, clearStudy }), [state, setStudy, clearStudy]);
  return (
    <ServicesContext.Provider value={services}>
      <StateContext.Provider value={value}>{children}</StateContext.Provider>
    </ServicesContext.Provider>
  );
}

export function useStudy() {
  const v = useContext(StateContext);
  if (!v) throw new Error('useStudy must be used inside <AppStateProvider>');
  return v;
}

export function useServices() {
  return useContext(ServicesContext);
}
