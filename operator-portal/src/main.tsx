import React from 'react';
import ReactDOM from 'react-dom/client';
import { ProtectedRoute }  from './components/ProtectedRoute';
import { OperatorPortal }  from './components/OperatorPortal';
import './styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ProtectedRoute>
      <OperatorPortal />
    </ProtectedRoute>
  </React.StrictMode>
);
