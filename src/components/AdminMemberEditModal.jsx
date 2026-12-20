import React, { useState } from 'react';
import { Pencil, X } from 'lucide-react';

export default function AdminMemberEditModal({
  member,
  busy,
  error,
  onClose,
  onSave
}) {
  const [fullName, setFullName] = useState(member.full_name || '');
  const [username, setUsername] = useState(member.username || '');

  const submit = (event) => {
    event.preventDefault();

    onSave(member.id, {
      full_name: fullName.trim(),
      username: username.trim().toLowerCase()
    });
  };

  return (
    <div className="gift-modal-overlay" onClick={onClose}>
      <section
        className="gift-modal member-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-member-title"
        onClick={event => event.stopPropagation()}
      >
        <button
          type="button"
          className="gift-modal-close"
          onClick={onClose}
          aria-label="Close member editor"
          disabled={busy}
        >
          <X size={20} />
        </button>

        <div className="gift-modal-icon">
          <Pencil size={30} />
        </div>

        <p className="eyebrow">MEMBER MANAGEMENT</p>
        <h2 id="edit-member-title">Edit approved member</h2>

        {error && (
          <div className="notice" role="alert">
            {error}
          </div>
        )}

        <form className="member-edit-form" onSubmit={submit}>
          <label>
            Full name
            <input
              required
              maxLength={100}
              value={fullName}
              onChange={event => setFullName(event.target.value)}
              autoComplete="name"
            />
          </label>

          <label>
            Username
            <input
              required
              minLength={3}
              maxLength={30}
              pattern="[A-Za-z0-9_.]+"
              value={username}
              onChange={event => setUsername(event.target.value)}
              autoComplete="username"
            />
          </label>

          <p className="member-edit-note">
            Changing the username also updates the member&apos;s sign-in name.
          </p>

          <div className="member-edit-actions">
            <button
              type="button"
              className="secondary"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button className="primary" type="submit" disabled={busy}>
              <Pencil size={15} />
              {busy ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
