import React, { useCallback, useEffect, useState } from 'react';
import {
  Megaphone,
  MessageSquare,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  X
} from 'lucide-react';

import { supabase } from '../lib/supabase.js';
import { readableError } from '../utils/errors.js';

function displayDate(value) {
  return new Date(value).toLocaleString();
}

function announcementPermissionError(error) {
  if (error?.code === '42501') {
    return 'Supabase denied this announcement change. Run supabase/migrations/20261220_admin_announcement_controls.sql in the connected project\'s SQL Editor, then confirm your profile is an approved admin.';
  }

  return readableError(error);
}

export default function CommunicationCenter({
  profile,
  members,
  isAdmin,
  messageModalOpen,
  onCloseMessageModal
}) {
  const [announcements, setAnnouncements] = useState([]);
  const [messages, setMessages] = useState([]);
  const [replies, setReplies] = useState([]);
  const [replyDrafts, setReplyDrafts] = useState({});
  const [subject, setSubject] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const [
        announcementsResult,
        messagesResult,
        repliesResult
      ] = await Promise.all([
        supabase
          .from('announcements')
          .select('id,author_id,title,body,created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('member_messages')
          .select('id,sender_id,subject,body,created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('message_replies')
          .select('id,message_id,sender_id,body,created_at')
          .order('created_at', { ascending: true })
      ]);

      const errors = [
        announcementsResult.error,
        messagesResult.error,
        repliesResult.error
      ].filter(Boolean);

      setAnnouncements(announcementsResult.data || []);
      setMessages(messagesResult.data || []);
      setReplies(repliesResult.data || []);

      if (errors.length > 0) {
        setError(errors.map(item => item.message).join(' | '));
      }

    } catch (loadError) {
      setError(readableError(loadError));

    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!messageModalOpen || isAdmin) return undefined;

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = event => {
      if (event.key === 'Escape') onCloseMessageModal();
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [messageModalOpen, isAdmin, onCloseMessageModal]);

  const getMemberName = (userId) => {
    if (userId === profile.id) {
      return isAdmin ? 'You (Admin)' : 'You';
    }

    if (!isAdmin) return 'Admin';

    const member = members.find(item => item.id === userId);
    if (!member) return 'Member';

    return member.username
      ? `${member.full_name || 'Member'} (@${member.username})`
      : member.full_name || 'Member';
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setNotice('');
    setError('');

    try {
      const { error: sendError } = await supabase
        .from('member_messages')
        .insert({
          sender_id: profile.id,
          subject: subject.trim(),
          body: messageBody.trim()
        });

      if (sendError) throw sendError;

      setSubject('');
      setMessageBody('');
      await loadData();
      setNotice('Your message was sent to the admin.');

    } catch (sendError) {
      setError(readableError(sendError));

    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (event, messageId) => {
    event.preventDefault();
    const body = (replyDrafts[messageId] || '').trim();
    if (busy || !body) return;

    setBusy(true);
    setNotice('');
    setError('');

    try {
      const { error: replyError } = await supabase
        .from('message_replies')
        .insert({
          message_id: messageId,
          sender_id: profile.id,
          body
        });

      if (replyError) throw replyError;

      setReplyDrafts(current => ({
        ...current,
        [messageId]: ''
      }));
      await loadData();
      setNotice('Your reply was sent.');

    } catch (replyError) {
      setError(readableError(replyError));

    } finally {
      setBusy(false);
    }
  };

  const publishAnnouncement = async (event) => {
    event.preventDefault();
    if (!isAdmin || busy) return;

    setBusy(true);
    setNotice('');
    setError('');

    try {
      const { error: publishError } = await supabase
        .from('announcements')
        .insert({
          author_id: profile.id,
          title: announcementTitle.trim(),
          body: announcementBody.trim()
        });

      if (publishError) throw publishError;

      setAnnouncementTitle('');
      setAnnouncementBody('');
      await loadData();
      setNotice('Announcement published to the member dashboard.');

    } catch (publishError) {
      setError(readableError(publishError));

    } finally {
      setBusy(false);
    }
  };

  const saveAnnouncement = async (event) => {
    event.preventDefault();
    if (!isAdmin || !editingAnnouncement || busy) return;

    setBusy(true);
    setNotice('');
    setError('');

    try {
      const {
        data: updatedAnnouncements,
        error: updateError
      } = await supabase
        .from('announcements')
        .update({
          title: editingAnnouncement.title.trim(),
          body: editingAnnouncement.body.trim()
        })
        .eq('id', editingAnnouncement.id)
        .select('id');

      if (updateError) throw updateError;
      if (!updatedAnnouncements?.length) {
        throw new Error(
          'No announcement was updated. Confirm the admin announcement permissions migration is applied.'
        );
      }

      setEditingAnnouncement(null);
      await loadData();
      setNotice('Announcement updated.');

    } catch (updateError) {
      setError(announcementPermissionError(updateError));

    } finally {
      setBusy(false);
    }
  };

  const deleteAnnouncement = async (announcementId) => {
    if (
      !isAdmin ||
      busy ||
      !window.confirm('Delete this announcement for all members?')
    ) {
      return;
    }

    setBusy(true);
    setNotice('');
    setError('');

    try {
      const {
        data: deletedAnnouncements,
        error: deleteError
      } = await supabase
        .from('announcements')
        .delete()
        .eq('id', announcementId)
        .select('id');

      if (deleteError) throw deleteError;
      if (!deletedAnnouncements?.length) {
        throw new Error(
          'No announcement was deleted. Confirm the admin announcement permissions migration is applied.'
        );
      }

      await loadData();
      setNotice('Announcement deleted.');

    } catch (deleteError) {
      setError(announcementPermissionError(deleteError));

    } finally {
      setBusy(false);
    }
  };

  const messagePanel = (
    <section className="communication-panel">
      <div className="communication-heading">
        <div>
          <p className="eyebrow">
            {isAdmin ? 'COMMUNITY SUPPORT' : 'NEED HELP?'}
          </p>
          <h2 id={!isAdmin ? 'message-admin-title' : undefined}>
            {isAdmin ? 'Member Messages' : 'Message the Admin'}
          </h2>
        </div>
        <MessageSquare size={22} />
      </div>

      {!isAdmin && (
        <form
          className="communication-form"
          onSubmit={sendMessage}
        >
          <label>
            Subject
            <input
              required
              maxLength={120}
              value={subject}
              onChange={event => setSubject(event.target.value)}
              placeholder="What do you need help with?"
            />
          </label>

          <label>
            Message
            <textarea
              required
              maxLength={5000}
              rows={4}
              value={messageBody}
              onChange={event => setMessageBody(event.target.value)}
              placeholder="Write your message to the admin"
            />
          </label>

          <button className="primary" type="submit" disabled={busy}>
            <Send size={15} />
            {busy ? 'Sending...' : 'Send message'}
          </button>
        </form>
      )}

      {loading ? (
        <p className="muted">Loading messages...</p>
      ) : messages.length === 0 ? (
        <p className="communication-empty">
          {isAdmin
            ? 'No member messages yet.'
            : 'Your messages to the admin will appear here.'}
        </p>
      ) : (
        <div className="message-thread-list">
          {messages.map(message => (
            <article className="message-thread" key={message.id}>
              <div className="message-thread-heading">
                <div>
                  <h3>{message.subject}</h3>
                  <small>{getMemberName(message.sender_id)}</small>
                </div>
                <small>{displayDate(message.created_at)}</small>
              </div>

              <p className="message-thread-body">
                {message.body}
              </p>

              <div className="message-replies">
                {replies
                  .filter(reply => reply.message_id === message.id)
                  .map(reply => (
                    <div className="message-reply" key={reply.id}>
                      <div className="message-reply-heading">
                        <strong>{getMemberName(reply.sender_id)}</strong>
                        <small>{displayDate(reply.created_at)}</small>
                      </div>
                      <p>{reply.body}</p>
                    </div>
                  ))}
              </div>

              <form
                className="message-reply-form"
                onSubmit={event => sendReply(event, message.id)}
              >
                <textarea
                  required
                  maxLength={5000}
                  rows={2}
                  value={replyDrafts[message.id] || ''}
                  onChange={event =>
                    setReplyDrafts(current => ({
                      ...current,
                      [message.id]: event.target.value
                    }))
                  }
                  aria-label={`Reply to ${message.subject}`}
                  placeholder="Write a reply"
                />
                <button
                  className="secondary"
                  type="submit"
                  disabled={busy || !(replyDrafts[message.id] || '').trim()}
                >
                  <Send size={14} />
                  Reply
                </button>
              </form>
            </article>
          ))}
        </div>
      )}

      <button
        className="secondary communication-refresh"
        type="button"
        onClick={loadData}
        disabled={loading || busy}
      >
        <RefreshCw size={15} />
        Refresh messages
      </button>
    </section>
  );

  return (
    <section className="communication-center">
      {notice && (!messageModalOpen || isAdmin) && (
        <div className="communication-notice" role="status">
          {notice}
        </div>
      )}

      {error && (!messageModalOpen || isAdmin) && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}

      <section className="communication-panel">
        <div className="communication-heading">
          <div>
            <p className="eyebrow">STAY CONNECTED</p>
            <h2>Announcements</h2>
          </div>
          <Megaphone size={22} />
        </div>

        {isAdmin && (
          <form
            className="communication-form"
            onSubmit={publishAnnouncement}
          >
            <label>
              Announcement title
              <input
                required
                maxLength={120}
                value={announcementTitle}
                onChange={event => setAnnouncementTitle(event.target.value)}
                placeholder="Announcement title"
              />
            </label>

            <label>
              Message for members
              <textarea
                required
                maxLength={5000}
                rows={3}
                value={announcementBody}
                onChange={event => setAnnouncementBody(event.target.value)}
                placeholder="Write an announcement for members"
              />
            </label>

            <button className="primary" type="submit" disabled={busy}>
              <Send size={15} />
              {busy ? 'Publishing...' : 'Publish announcement'}
            </button>
          </form>
        )}

        {loading ? (
          <p className="muted">Loading announcements...</p>
        ) : announcements.length === 0 ? (
          <p className="communication-empty">
            No announcements yet.
          </p>
        ) : (
          <div className="announcement-list">
            {announcements.map(announcement => (
              <article
                className="announcement-card"
                key={announcement.id}
              >
                {isAdmin && editingAnnouncement?.id === announcement.id ? (
                  <form
                    className="announcement-edit-form"
                    onSubmit={saveAnnouncement}
                  >
                    <label>
                      Announcement title
                      <input
                        required
                        maxLength={120}
                        value={editingAnnouncement.title}
                        onChange={event =>
                          setEditingAnnouncement(current => ({
                            ...current,
                            title: event.target.value
                          }))
                        }
                      />
                    </label>
                    <label>
                      Message for members
                      <textarea
                        required
                        maxLength={5000}
                        rows={3}
                        value={editingAnnouncement.body}
                        onChange={event =>
                          setEditingAnnouncement(current => ({
                            ...current,
                            body: event.target.value
                          }))
                        }
                      />
                    </label>
                    <div className="announcement-actions">
                      <button
                        className="secondary"
                        type="button"
                        onClick={() => setEditingAnnouncement(null)}
                        disabled={busy}
                      >
                        <X size={14} />
                        Cancel
                      </button>
                      <button
                        className="primary"
                        type="submit"
                        disabled={busy}
                      >
                        <Pencil size={14} />
                        {busy ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="announcement-card-heading">
                      <h3>{announcement.title}</h3>
                      {isAdmin && (
                        <div className="announcement-actions">
                          <button
                            className="secondary"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setEditingAnnouncement({
                                id: announcement.id,
                                title: announcement.title,
                                body: announcement.body
                              })
                            }
                            aria-label={`Edit ${announcement.title}`}
                          >
                            <Pencil size={14} />
                            Edit
                          </button>
                          <button
                            className="secondary announcement-delete"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              deleteAnnouncement(announcement.id)
                            }
                            aria-label={`Delete ${announcement.title}`}
                          >
                            <Trash2 size={14} />
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <p>{announcement.body}</p>
                    <small>
                      {getMemberName(announcement.author_id)}
                      {' · '}
                      {displayDate(announcement.created_at)}
                    </small>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {isAdmin
        ? messagePanel
        : messageModalOpen && (
            <div
              className="message-modal-backdrop"
              onClick={onCloseMessageModal}
            >
              <div
                className="message-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="message-admin-title"
                onClick={event => event.stopPropagation()}
              >
                <button
                  className="icon-button message-modal-close"
                  type="button"
                  onClick={onCloseMessageModal}
                  aria-label="Close message form"
                  title="Close"
                >
                  <X size={18} />
                </button>
                {notice && (
                  <div className="communication-notice" role="status">
                    {notice}
                  </div>
                )}
                {error && (
                  <div className="notice" role="alert">
                    {error}
                  </div>
                )}
                {messagePanel}
              </div>
            </div>
          )}
    </section>
  );
}
