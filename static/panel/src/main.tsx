import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Admin } from './Admin';
import './styles.css';

async function theme() {
  if (import.meta.env.DEV) {
    // Outside Jira: load the token themes ourselves. ?theme=dark to check dark mode.
    const { setGlobalTheme } = await import('@atlaskit/tokens/set-global-theme');
    const dark = new URLSearchParams(location.search).get('theme') === 'dark';
    await setGlobalTheme({ colorMode: dark ? 'dark' : 'light', typography: 'typography' });
  } else {
    const { view } = await import('@forge/bridge');
    await view.theme.enable();   // follows the user's Jira theme, including dark
  }
}

/** One bundle, two surfaces: the issue panel and the Jira admin page (Redline settings). */
async function isAdmin() {
  if (import.meta.env.DEV) return new URLSearchParams(location.search).has('admin');
  const { view } = await import('@forge/bridge');
  return (await view.getContext()).moduleKey === 'redline-settings';
}

void theme().then(isAdmin, () => false).then((admin) =>
  createRoot(document.getElementById('root')!).render(<StrictMode>{admin ? <Admin /> : <App />}</StrictMode>));
