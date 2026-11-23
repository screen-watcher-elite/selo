import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Badge, Button, Card, CardHeader, CardTitle } from './components/ui';

const PlaceholderWorkspace: React.FC = () => {
  const { activeView, resolvedTheme, toggleTheme, settings } = useApp();

  return (
    <div className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
      <Card className="max-w-md w-full">
        <CardHeader>
          <div>
            <CardTitle className="text-base">Self-Manage Workspace</CardTitle>
            <p className="text-xs text-muted mt-1">
              Foundation scaffold ready ({settings.userName})
            </p>
          </div>
          <Badge variant="accent">{activeView}</Badge>
        </CardHeader>
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-muted">
            Theme: {resolvedTheme}
          </span>
          <Button size="sm" variant="secondary" onClick={toggleTheme}>
            Toggle Theme
          </Button>
        </div>
      </Card>
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <PlaceholderWorkspace />
    </AppProvider>
  );
}

export default App;
