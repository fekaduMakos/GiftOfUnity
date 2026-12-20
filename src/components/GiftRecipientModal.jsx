
import React from 'react';
import { Gift, X, Heart } from 'lucide-react';

export default function GiftRecipientModal({
  recipient,
  onClose
}) {
  if (!recipient) return null;

  return (
    <div className="gift-modal-overlay" onClick={onClose}>
      <div
        className="gift-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="gift-modal-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </button>

        <div className="gift-modal-icon">
          <Gift size={36} />
        </div>

        <h2>Your Secret Gift Recipient</h2>

        <p>
          You have been assigned to give a gift to:
        </p>

        <div className="gift-recipient-name">
          {recipient.full_name || recipient.name || 'Member'}
        </div>

        <p className="gift-secret-message">
          <Heart size={16} />
          Keep it secret and spread kindness!
        </p>

        <button
          className="gift-modal-done"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  );
}
