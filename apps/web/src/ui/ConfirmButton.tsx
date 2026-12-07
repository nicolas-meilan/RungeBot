import { useState } from 'react';
import ui from './ui.module.css';

/**
 * A destructive action in two steps: the button asks, and only "Confirm" runs it. `label` names
 * the action for screen readers (for example "Delete !hola").
 */
export const ConfirmButton = ({ children = 'Delete', label, question, onConfirm, pending = false }: {
  children?: string;
  label: string;
  question: string;
  onConfirm: () => void;
  pending?: boolean;
}) => {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={ui.danger} aria-label={label} onClick={() => setAsking(true)} disabled={pending}>
        {children}
      </button>
    );
  }
  return (
    <span className={ui.confirm} role="group" aria-label={question}>
      <span>{question}</span>
      <button
        type="button"
        className={ui.dangerSolid}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Confirm
      </button>
      <button type="button" className={ui.button} onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
};
