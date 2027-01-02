import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/wght.css';
import './styles/app.css';
import App from './App';
import { bootRepo } from './lib/repo';

// The app is a PWA whose service worker precaches the whole shell, so an
// already-open page keeps running the old version after a new deployment has
// been installed. When a new worker takes over a page that was already
// controlled (not the very first install), reload once so the update shows up
// without the user having to know about service workers.
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}

// Open IndexedDB and load the active library before the first render so the
// app never flashes the default placeholder profile over real data.
void bootRepo().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
