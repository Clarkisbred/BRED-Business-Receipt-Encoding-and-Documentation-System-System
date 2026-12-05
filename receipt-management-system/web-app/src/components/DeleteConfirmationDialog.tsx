import { useId } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface DeleteConfirmationDialogProps {
  itemName: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmationDialog({
  itemName,
  busy,
  onCancel,
  onConfirm,
}: DeleteConfirmationDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <ModalDialog
      labelledBy={titleId}
      describedBy={descriptionId}
      className="delete-confirmation-modal"
      onClose={onCancel}
    >
      <section className="panel delete-confirmation" aria-labelledby={titleId}>
        <div className="delete-confirmation-icon" aria-hidden="true">
          <Trash2 size={20} />
        </div>
        <div className="delete-confirmation-copy">
          <h3 id={titleId}>Delete {itemName}?</h3>
          <p id={descriptionId}>This action cannot be undone.</p>
        </div>
        <div className="module-form-actions">
          <button className="button button-secondary" type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className="button button-delete"
            type="button"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </section>
    </ModalDialog>
  );
}
