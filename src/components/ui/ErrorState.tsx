import { WarningCircle } from '@phosphor-icons/react';
import { StateBlock, type EmptyStateProps } from './EmptyState.tsx';

/** Error variant of EmptyState: danger tile, WarningCircle icon, announced via role="alert". */
export function ErrorState(props: Omit<EmptyStateProps, 'icon'> & { icon?: EmptyStateProps['icon'] }) {
  return (
    <div role="alert">
      <StateBlock {...props} icon={props.icon ?? WarningCircle} tone="error" />
    </div>
  );
}
