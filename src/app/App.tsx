import { BrowserRouter } from 'react-router-dom';
import { AppRouter } from '@/app/router';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AuthProvider } from '@/features/auth/AuthContext';

export function App() {
  return (
    <ErrorBoundary variant="root">
      <BrowserRouter useTransitions={false}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
