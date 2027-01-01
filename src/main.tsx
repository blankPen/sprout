import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/wght.css';
import './styles/app.css';
import App from './App';
import { bootRepo } from './lib/repo';

// Open IndexedDB and load the active library before the first render so the
// app never flashes the default placeholder profile over real data.
void bootRepo().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
