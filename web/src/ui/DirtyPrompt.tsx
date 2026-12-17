// Modal shown before discarding unsaved edits on Open/New.

interface DirtyPromptProps {
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export function DirtyPrompt({ onSave, onDiscard, onCancel }: DirtyPromptProps) {
  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dirty-title"
        data-testid="dirty-prompt"
      >
        <h2 id="dirty-title">Unsaved changes</h2>
        <p>Save your project before continuing, or discard the changes.</p>
        <div className="modal-actions">
          <button
            type="button"
            className="button"
            onClick={onCancel}
            data-testid="dirty-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="button"
            onClick={onDiscard}
            data-testid="dirty-discard"
          >
            Discard
          </button>
          <button
            type="button"
            className="button primary"
            autoFocus
            onClick={onSave}
            data-testid="dirty-save"
          >
            Save Project
          </button>
        </div>
      </div>
    </div>
  );
}
