import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../../components/ui/Button';

/** Says that figures could not be loaded, in place of showing them as zero. */
export function LoadError({ message, onRetry }) {
  return (
    <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-red-900 text-xs flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
        <span>{message}</span>
      </div>
      <Button size="xs" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
