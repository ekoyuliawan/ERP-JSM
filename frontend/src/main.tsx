import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { createAppQueryClient } from './lib/queryClient';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Elemen #root tidak ditemukan di index.html');
}

createRoot(container).render(
  <StrictMode>
    <App queryClient={createAppQueryClient()} />
  </StrictMode>,
);
