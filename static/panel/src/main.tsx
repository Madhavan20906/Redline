import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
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

void theme().finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
