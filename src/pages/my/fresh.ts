import { useLocation } from 'react-router-dom';

/** Set by the form that has just written this down: the page then begins with the good news. */
export const useFresh = () => (useLocation().state as { fresh?: 'new' | 'edit' } | null)?.fresh;
