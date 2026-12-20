
import './App.css';

import React, {
  useCallback,
  useEffect,
  useState
} from 'react';

import {
  Gift,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  HeartHandshake,
  AlertCircle,
  CheckCircle,
  XCircle,
  Search,
  CalendarDays,
  X,
  Heart,
  Moon,
  Sun,
  MessageSquare,
  Pencil,
  UserX
} from 'lucide-react';

import AuthScreen from './components/AuthScreen.jsx';
import CommunicationCenter from './components/CommunicationCenter.jsx';
import EventCard from './components/EventCard.jsx';
import AdminMemberEditModal from './components/AdminMemberEditModal.jsx';

import {
  supabase,
  isSupabaseConfigured
} from './lib/supabase.js';

import { readableError } from './utils/errors.js';

// ==========================================
// USERNAME AUTHENTICATION CONFIGURATION
// ==========================================

// Usernames are mapped to valid-format, non-deliverable identifiers for
// Supabase password authentication.
//
// IMPORTANT:
// Disable email confirmation in Supabase Auth.
// These addresses use the reserved example.com domain and cannot receive email.

const AUTH_USERNAME_DOMAIN = 'example.com';

const usernameToAuthEmail = (username) => {
  const cleanUsername = username.trim().toLowerCase();

  // Allow the existing admin to use the original email.
  if (cleanUsername.includes('@')) {
    return cleanUsername;
  }

  return `${cleanUsername}@${AUTH_USERNAME_DOMAIN}`;
};

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);

  const [events, setEvents] = useState([]);
  const [joinedIds, setJoinedIds] = useState([]);
  const [members, setMembers] = useState([]);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [editingEventId, setEditingEventId] = useState(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('pending');
  const [editingMember, setEditingMember] = useState(null);
  const [memberEditError, setMemberEditError] = useState('');
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [theme, setTheme] = useState(() =>
    window.localStorage.getItem('gift-of-unity-theme') === 'dark'
      ? 'dark'
      : 'light'
  );
  const closeMessageModal = useCallback(
    () => setMessageModalOpen(false),
    []
  );

  // Gift recipient popup state
  const [recipientLoading, setRecipientLoading] = useState(false);
  const [recipientModal, setRecipientModal] = useState(null);
  const [generatingEventId, setGeneratingEventId] = useState(null);
  const [assignmentResult, setAssignmentResult] = useState(null);
  const [assignmentError, setAssignmentError] = useState('');

  const [newEvent, setNewEvent] = useState({
    event_name: '',
    description: '',
    event_date: ''
  });

  const isAdmin =
    profile?.role === 'admin' &&
    profile?.approval_status === 'approved';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('gift-of-unity-theme', theme);
  }, [theme]);

  // ==========================================
  // LOAD PROFILE, MEMBERS, EVENTS AND JOINS
  // ==========================================

  const loadData = useCallback(async (user) => {
    if (!user) return;

    setProfileLoading(true);
    setNotice('');

    const errors = [];

    try {
      // Load current user's profile
      const {
        data: profileData,
        error: profileError
      } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

      if (profileError) {
        throw new Error(
          'PROFILE ERROR: ' + profileError.message
        );
      }

      if (!profileData) {
        throw new Error(
          'PROFILE NOT FOUND: No profile matches your authenticated account.'
        );
      }

      setProfile(profileData);

      // Load all members for administrators
      if (
        profileData.role === 'admin' &&
        profileData.approval_status === 'approved'
      ) {
        const {
          data: memberData,
          error: memberError
        } = await supabase
          .from('profiles')
          .select(
            'id,full_name,username,role,approval_status,created_at'
          )
          .order('created_at', {
            ascending: false
          });

        if (memberError) {
          errors.push(
            'MEMBERS ERROR: ' + memberError.message
          );

          setMembers([]);
        } else {
          setMembers(memberData || []);
        }
      } else {
        setMembers([]);
      }

      // Load events and current user's participation
      const [
        eventsResult,
        joinsResult
      ] = await Promise.all([
        supabase
          .from('events')
          .select(
            'id,event_name,description,event_date,status,created_at'
          )
          .order('created_at', {
            ascending: false
          }),

        supabase
          .from('event_participants')
          .select('event_id')
          .eq('user_id', user.id)
      ]);

      if (eventsResult.error) {
        errors.push(
          'EVENTS ERROR: ' +
          eventsResult.error.message
        );
      }

      if (joinsResult.error) {
        errors.push(
          'PARTICIPANTS ERROR: ' +
          joinsResult.error.message
        );
      }

      const eventRows = eventsResult.data || [];
      const joinRows = joinsResult.data || [];

      setJoinedIds(
        joinRows.map(item => item.event_id)
      );

      let eventData = eventRows.map(event => ({
        ...event,
        participant_count: 0,
        assignment_count: 0
      }));

      // Participant statistics are restricted to approved accounts.
      if (
        profileData.approval_status === 'approved' &&
        eventRows.length > 0
      ) {
        const countResults = await Promise.all(
          eventRows.map(async event => {
            const {
              data,
              error
            } = await supabase.rpc(
              'get_event_participant_stats',
              { p_event_id: event.id }
            );

            if (error) {
              errors.push(
                `COUNT ERROR (${event.event_name}): ${error.message}`
              );

              return [event.id, 0, 0];
            }

            const stats = Array.isArray(data)
              ? data[0]
              : data;

            return [
              event.id,
              stats?.participant_count ?? 0,
              stats?.assignment_count ?? 0
            ];
          })
        );

        const countMap = Object.fromEntries(
          countResults.map(
            ([eventId, participantCount, assignmentCount]) => [
              eventId,
              {
                participant_count: participantCount,
                assignment_count: assignmentCount
              }
            ]
          )
        );

        eventData = eventRows.map(event => {
          const stats = countMap[event.id] || {
            participant_count: 0,
            assignment_count: 0
          };
          const assignmentsReady =
            stats.participant_count >= 2 &&
            stats.assignment_count === stats.participant_count;

          return {
            ...event,
            ...stats,
            status:
              assignmentsReady && event.status === 'registration_closed'
                ? 'assignments_generated'
                : event.status
          };
        });
      }

      setEvents(eventData);

      if (errors.length > 0) {
        setNotice(errors.join(' | '));
      }

    } catch (error) {
      console.error(
        'Gift of Unity loading error:',
        error
      );

      setProfile(null);

      setNotice(
        error.message || readableError(error)
      );

    } finally {
      setProfileLoading(false);
    }
  }, []);

  // ==========================================
  // AUTHENTICATION INITIALIZATION
  // ==========================================

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let alive = true;

    const initialize = async () => {
      try {
        const {
          data,
          error
        } = await supabase.auth.getSession();

        if (error) throw error;
        if (!alive) return;

        const current = data.session;

        setSession(current);

        if (current?.user) {
          await loadData(current.user);
        }

      } catch (error) {
        if (alive) {
          console.error(error);
          setNotice(readableError(error));
        }

      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };

    initialize();

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange(
      (event, current) => {
        if (!alive) return;

        setSession(current);

        if (!current) {
          setProfile(null);
          setEvents([]);
          setJoinedIds([]);
          setMembers([]);
          setNotice('');
          setProfileLoading(false);
          setRecipientModal(null);
          return;
        }

        if (
          event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED'
        ) {
          Promise.resolve().then(() => {
            if (alive) {
              loadData(current.user).catch(error => {
                console.error(error);
                setNotice(readableError(error));
              });
            }
          });
        }
      }
    );

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [loadData]);

  // ==========================================
  // SIGN IN USING USERNAME AND PASSWORD
  // ==========================================

  const signIn = async ({ username, password }) => {
    setBusy(true);
    setAuthNotice('');

    try {
      if (!username?.trim() || !password) {
        throw new Error(
          'Please enter your username and password.'
        );
      }

      const authEmail = usernameToAuthEmail(username);

      const {
        error
      } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password
      });

      if (error) throw error;

    } catch (error) {
      console.error('Sign in error:', error);

      setAuthNotice(
        readableError(error)
      );

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // REGISTER USING FULL NAME, USERNAME, PASSWORD
  // ==========================================

  const signUp = async ({
    full_name,
    username,
    password
  }) => {
    setBusy(true);
    setAuthNotice('');

    try {
      const cleanName = full_name?.trim();
      const cleanUsername = username?.trim().toLowerCase();

      if (!cleanName) {
        throw new Error(
          'Please enter your full name.'
        );
      }

      if (!cleanUsername) {
        throw new Error(
          'Please enter a username.'
        );
      }

      if (cleanUsername.length < 3) {
        throw new Error(
          'Username must contain at least 3 characters.'
        );
      }

      if (!/^[a-zA-Z0-9_.]+$/.test(cleanUsername)) {
        throw new Error(
          'Username can contain only letters, numbers, underscores and periods.'
        );
      }

      if (!password || password.length < 6) {
        throw new Error(
          'Password must contain at least 6 characters.'
        );
      }

      const authEmail = usernameToAuthEmail(cleanUsername);

      const {
        data,
        error
      } = await supabase.auth.signUp({
        email: authEmail,
        password,

        options: {
          data: {
            full_name: cleanName,
            username: cleanUsername
          }
        }
      });

      if (error) throw error;

      if (!data.user) {
        throw new Error(
          'Registration did not return a user account. Please try again.'
        );
      }

      if (data.session) {
        setAuthNotice(
          'Account created successfully. Your account is waiting for administrator approval.'
        );
      } else {
        setAuthNotice(
          'Email confirmation is enabled in Supabase, but username accounts cannot receive email. Disable email confirmation in Supabase Auth, then try again.'
        );
      }

    } catch (error) {
      console.error('Registration error:', error);

      setAuthNotice(
        readableError(error)
      );

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // REFRESH
  // ==========================================

  const refresh = async () => {
    if (!session?.user) return;

    setBusy(true);

    try {
      await loadData(session.user);

    } catch (error) {
      setNotice(readableError(error));

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // VIEW MY GIFT RECIPIENT
  // ==========================================

  const viewMyGiftRecipient = async (eventId) => {
    if (!session?.user || recipientLoading) return;

    const selectedEvent = events.find(
      event => event.id === eventId
    );

    setRecipientLoading(true);
    setNotice('');
    setRecipientModal(null);

    try {
      if (!selectedEvent) {
        throw new Error('Event not found.');
      }

      if (!joinedIds.includes(eventId)) {
        throw new Error(
          'You must join this event to view your gift recipient.'
        );
      }

      // Secure RPC:
      // Returns only the currently authenticated member's recipient.
      const {
        data,
        error
      } = await supabase.rpc(
        'get_my_gift_recipient',
        {
          p_event_id: eventId
        }
      );

      if (error) throw error;

      const result = Array.isArray(data)
        ? data[0]
        : data;

      if (!result?.recipient_name) {
        throw new Error(
          'Your gift recipient has not been assigned yet. Please contact the administrator.'
        );
      }

      setRecipientModal({
        eventName: selectedEvent.event_name,
        recipientName: result.recipient_name
      });

    } catch (error) {
      const message = readableError(error);
      console.error(
        'Gift recipient error:',
        error
      );

      setNotice('GIFT RECIPIENT ERROR: ' + message);
      setRecipientModal({
        eventName: selectedEvent?.event_name || 'this event',
        error: message
      });

    } finally {
      setRecipientLoading(false);
    }
  };

  // ==========================================
  // MEMBER APPROVAL / REJECTION
  // ==========================================

  const updateMemberStatus = async (
    memberId,
    status,
    successMessage
  ) => {
    if (!isAdmin || busy) return;

    if (!['approved', 'rejected'].includes(status)) {
      return;
    }

    if (memberId === session?.user?.id) {
      setNotice(
        'You cannot change your own admin approval status here.'
      );

      return;
    }

    setBusy(true);
    setNotice('');

    try {
      const {
        data,
        error
      } = await supabase
        .from('profiles')
        .update({
          approval_status: status
        })
        .eq('id', memberId)
        .select('id,approval_status')
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        throw new Error(
          'No member was updated. Check your admin UPDATE RLS policy.'
        );
      }

      setNotice(
        successMessage ||
        (status === 'approved'
          ? 'Member approved successfully.'
          : 'Member application rejected.')
      );

      await loadData(session.user);

    } catch (error) {
      console.error(
        'Member update error:',
        error
      );

      setNotice(
        'MEMBER UPDATE ERROR: ' +
        readableError(error)
      );

    } finally {
      setBusy(false);
    }
  };

  const saveMemberDetails = async (memberId, details) => {
    if (!isAdmin || busy) return;

    setBusy(true);
    setNotice('');
    setMemberEditError('');

    try {
      const { data, error } = await supabase.functions.invoke(
        'admin-update-member',
        {
          body: {
            member_id: memberId,
            full_name: details.full_name,
            username: details.username
          }
        }
      );

      if (error) {
        if (error.context instanceof Response) {
          const response = await error.context.json();
          if (response?.error) throw new Error(response.error);
        }
        throw error;
      }

      if (data?.error) throw new Error(data.error);

      setEditingMember(null);
      setMemberEditError('');
      setNotice('Member details updated successfully.');
      await loadData(session.user);

    } catch (error) {
      const message = readableError(error);
      setMemberEditError(message);
      setNotice(
        'MEMBER UPDATE ERROR: ' +
        message
      );

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // JOIN EVENT
  // ==========================================

  const joinEvent = async (eventId) => {
    if (!session?.user || busy) return;

    if (profile?.approval_status !== 'approved') {
      setNotice(
        'Your account must be approved before joining an event.'
      );

      return;
    }

    setBusy(true);
    setNotice('');

    try {
      const {
        error
      } = await supabase
        .from('event_participants')
        .insert({
          event_id: eventId,
          user_id: session.user.id
        });

      if (error) throw error;

      setNotice(
        'You successfully joined the event.'
      );

      await loadData(session.user);

    } catch (error) {
      setNotice(readableError(error));

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // UPDATE EVENT STATUS
  // ==========================================

  const updateStatus = async (eventId, status, successMessage) => {
    if (!isAdmin || busy) return;

    setBusy(true);
    setNotice('');

    try {
      const {
        error
      } = await supabase
        .from('events')
        .update({ status })
        .eq('id', eventId);

      if (error) throw error;

      setNotice(successMessage || 'Event status updated.');

      await loadData(session.user);

    } catch (error) {
      setNotice(readableError(error));

    } finally {
      setBusy(false);
    }
  };

  const archiveEvent = async (event) => {
    if (
      !isAdmin ||
      busy ||
      event.status === 'cancelled' ||
      !window.confirm(
        `Archive "${event.event_name}"? It will be marked cancelled, while its participants and assignments remain saved.`
      )
    ) {
      return;
    }

    await updateStatus(
      event.id,
      'cancelled',
      'Event archived as cancelled. Its participants and assignments were preserved.'
    );
  };

  // ==========================================
  // GENERATE GIFT ASSIGNMENTS
  // ==========================================

  const generateAssignments = async (eventId) => {
    if (!isAdmin) {
      setNotice('Only an approved administrator can generate assignments.');
      return;
    }

    if (busy) return;

    const selectedEvent = events.find(event => event.id === eventId);
    if (
      selectedEvent &&
      selectedEvent.assignment_count !== selectedEvent.participant_count &&
      (
        selectedEvent.assignment_count > 0 ||
        ['assignments_generated', 'reveal_open'].includes(selectedEvent.status)
      ) &&
      !window.confirm(
        'The existing assignments are incomplete or include inactive members. Replace them with a complete draw for approved members? Existing pairings will change.'
      )
    ) {
      return;
    }

    setBusy(true);
    setGeneratingEventId(eventId);
    setNotice('');
    setAssignmentResult(null);
    setAssignmentError('');

    try {
      const {
        data,
        error
      } = await supabase.rpc(
        'generate_event_assignments',
        { p_event_id: eventId }
      );

      if (error) throw error;

      const participantCount = Number(data);
      const eventName =
        selectedEvent?.event_name ||
        'your event';

      setEvents(currentEvents =>
        currentEvents.map(event =>
          event.id === eventId
            ? {
                ...event,
                status: 'assignments_generated',
                participant_count: participantCount,
                assignment_count: participantCount
              }
            : event
        )
      );

      const {
        data: assignmentRows,
        error: assignmentListError
      } = await supabase.rpc(
        'get_event_assignments_admin',
        { p_event_id: eventId }
      );

      if (assignmentListError) {
        console.error(
          'Generated assignments could not be loaded:',
          assignmentListError
        );
        setNotice(
          `Assignments were generated for ${participantCount} members, but the admin list could not be loaded: ${readableError(assignmentListError)}`
        );
        setAssignmentError(readableError(assignmentListError));
        return;
      }

      setAssignmentResult({
        eventName,
        participantCount,
        assignments: assignmentRows || []
      });

    } catch (error) {
      console.error('Assignment generation error:', error);
      const message =
        /Some assignments already exist\. Contact the administrator before retrying\./i
          .test(error?.message || '')
          ? 'Supabase is still using the old assignment function. Run supabase/migrations/20261220_repair_partial_assignments.sql in the same project connected to Vercel, then retry.'
          : readableError(error);
      setNotice(
        'ASSIGNMENT GENERATION ERROR: ' +
        message
      );
      setAssignmentError(message);

    } finally {
      setBusy(false);
      setGeneratingEventId(null);
    }
  };

  const viewEventAssignments = async (eventId) => {
    if (!isAdmin || busy) return;

    setBusy(true);
    setNotice('');
    setAssignmentResult(null);
    setAssignmentError('');

    try {
      const {
        data,
        error
      } = await supabase.rpc(
        'get_event_assignments_admin',
        { p_event_id: eventId }
      );

      if (error) throw error;

      const assignments = Array.isArray(data) ? data : [];

      if (assignments.length === 0) {
        throw new Error('No assignments were found for this event.');
      }

      const eventName =
        events.find(event => event.id === eventId)?.event_name ||
        'your event';

      setAssignmentResult({
        eventName,
        participantCount: assignments.length,
        assignments
      });

    } catch (error) {
      console.error('Assignment list error:', error);
      const message = readableError(error);
      setNotice('ASSIGNMENT LIST ERROR: ' + message);
      setAssignmentError(message);

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // CREATE EVENT
  // ==========================================

  const saveEvent = async (e) => {
    e.preventDefault();

    if (!session?.user || !isAdmin || busy) return;

    setBusy(true);
    setNotice('');

    try {
      const payload = {
        event_name: newEvent.event_name.trim(),
        description: newEvent.description.trim(),
        event_date: newEvent.event_date || null
      };

      const query = editingEventId
        ? supabase
            .from('events')
            .update(payload)
            .eq('id', editingEventId)
        : supabase
            .from('events')
            .insert({
              ...payload,
              status: 'draft',
              created_by: session.user.id
            });

      const { error } = await query;

      if (error) throw error;

      setNotice(
        editingEventId
          ? 'Event details updated successfully.'
          : 'Event created successfully.'
      );

      setNewEvent({
        event_name: '',
        description: '',
        event_date: ''
      });

      setEditingEventId(null);
      setShowCreate(false);

      await loadData(session.user);

    } catch (error) {
      setNotice(readableError(error));

    } finally {
      setBusy(false);
    }
  };

  const editEvent = (event) => {
    setNewEvent({
      event_name: event.event_name || '',
      description: event.description || '',
      event_date: event.event_date || ''
    });
    setEditingEventId(event.id);
    setShowCreate(true);
  };

  const cancelEventEdit = () => {
    setNewEvent({
      event_name: '',
      description: '',
      event_date: ''
    });
    setEditingEventId(null);
    setShowCreate(false);
  };

  // ==========================================
  // SIGN OUT
  // ==========================================

  const signOut = async () => {
    setBusy(true);

    try {
      const {
        error
      } = await supabase.auth.signOut();

      if (error) throw error;

      setProfile(null);
      setEvents([]);
      setJoinedIds([]);
      setMembers([]);
      setNotice('');
      setRecipientModal(null);
      setAssignmentResult(null);

    } catch (error) {
      setNotice(readableError(error));

    } finally {
      setBusy(false);
    }
  };

  // ==========================================
  // FILTER MEMBERS
  // ==========================================

  const pendingMembers = members.filter(
    member => member.approval_status === 'pending'
  );

  const approvedMembers = members.filter(
    member => member.approval_status === 'approved'
  );

  const rejectedMembers = members.filter(
    member => member.approval_status === 'rejected'
  );

  const filteredMembers = members.filter(member => {
    const matchesStatus =
      memberFilter === 'all' ||
      member.approval_status === memberFilter;

    const search = memberSearch.trim().toLowerCase();

    const matchesSearch =
      !search ||
      (member.full_name || '').toLowerCase().includes(search) ||
      (member.username || '').toLowerCase().includes(search);

    return matchesStatus && matchesSearch;
  });

  // ==========================================
  // SUPABASE SETUP SCREEN
  // ==========================================

  if (!isSupabaseConfigured) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <Gift size={34} />

          <h1>Gift of Unity</h1>

          <h2>Supabase setup required</h2>

          <p>
            Create a .env file in the project root.
            Add your Supabase Project URL and
            Publishable Key. Then restart npm run dev.
          </p>
        </div>
      </main>
    );
  }

  // ==========================================
  // INITIAL LOADING
  // ==========================================

  if (loading) {
    return (
      <div className="loading">
        Loading Gift of Unity...
      </div>
    );
  }

  // ==========================================
  // LOGIN SCREEN
  // ==========================================

  if (!session) {
    return (
      <AuthScreen
        onSignIn={signIn}
        onSignUp={signUp}
        busy={busy}
        notice={authNotice}
      />
    );
  }

  // ==========================================
  // PROFILE LOADING / ERROR SCREEN
  // ==========================================

  if (!profile) {
    return (
      <main className="loading">
        {profileLoading ? (
          <>
            <RefreshCw size={28} />

            <h2>
              Loading your member profile...
            </h2>
          </>
        ) : (
          <>
            <AlertCircle size={32} />

            <h2>
              Unable to load your member profile
            </h2>

            <p>
              {notice ||
                'Your profile could not be retrieved.'}
            </p>

            <div className="heading-actions">
              <button
                className="primary"
                onClick={refresh}
                disabled={busy}
              >
                <RefreshCw size={16} />
                Retry
              </button>

              <button
                className="secondary"
                onClick={signOut}
                disabled={busy}
              >
                <LogOut size={16} />
                Sign out
              </button>
            </div>
          </>
        )}
      </main>
    );
  }

  // ==========================================
  // MAIN APPLICATION
  // ==========================================

  return (
    <div className="app-shell">

      {/* HEADER */}

      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Gift size={22} />
          </div>

          <div>
            <b>Gift of Unity</b>
            <small>WCU Media Team</small>
          </div>
        </div>

        <div className="top-actions">
          <span className="user-name">
            {profile.full_name || 'Member'}
          </span>

          {isAdmin && (
            <span className="admin-badge">
              <ShieldCheck size={15} />
              Admin
            </span>
          )}

          <button
            className="icon-button"
            onClick={() =>
              setTheme(current => current === 'dark' ? 'light' : 'dark')
            }
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          {!isAdmin && (
            <button
              className="top-contact-button"
              type="button"
              onClick={() => setMessageModalOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={messageModalOpen}
              aria-label="Message the Admin"
              title="Message the Admin"
            >
              <MessageSquare size={16} />
              <span>Message Admin</span>
            </button>
          )}

          <button
            className="icon-button"
            onClick={refresh}
            disabled={busy}
            title="Refresh"
          >
            <RefreshCw size={17} />
          </button>

          <button
            className="icon-button"
            onClick={signOut}
            disabled={busy}
            title="Sign out"
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>

      <main className="main-content">

        {/* WELCOME */}

        <section className="welcome">
          <div>
            <p className="eyebrow">
              ONE TEAM · ONE LOVE · ONE GIFT
            </p>

            <h1>
              Welcome, {
                profile.full_name?.split(' ')[0] ||
                'Member'
              }!
            </h1>

            <p>
              Small gifts. Genuine love. Stronger unity.
            </p>
          </div>

          <div className="welcome-art">
            <HeartHandshake size={62} />
          </div>
        </section>

        {/* NOTIFICATIONS */}

        {notice && (
          <div className="notice page-notice">
            <span>{notice}</span>

            <button
              onClick={() => setNotice('')}
              aria-label="Close notification"
            >
              ×
            </button>
          </div>
        )}

        {/* ACCOUNT APPROVAL */}

        {profile.approval_status !== 'approved' ? (
          <section className="pending-card">
            <ShieldCheck size={30} />

            <div>
              <h2>
                {profile.approval_status === 'rejected'
                  ? 'Account application rejected'
                  : 'Account awaiting approval'}
              </h2>

              <p>
                {profile.approval_status === 'rejected'
                  ? 'Your membership application has been rejected. Please contact the administrator for more information.'
                  : 'Your account has been created. An administrator must approve it before you can join events.'}
              </p>

              <p className="muted">
                Current status:
                <b>
                  {' '}
                  {profile.approval_status || 'unknown'}
                </b>
              </p>
            </div>
          </section>
        ) : (
          <>

            {/* ADMIN MEMBER MANAGEMENT */}

            {isAdmin && (
              <section className="member-management">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">
                      YOUR COMMUNITY
                    </p>

                    <h2>Member Management</h2>

                    <p className="muted">
                      Review and manage member registrations.
                    </p>
                  </div>

                  <button
                    className="secondary"
                    onClick={refresh}
                    disabled={busy}
                  >
                    <RefreshCw size={16} />
                    Refresh members
                  </button>
                </div>

                <div className="member-stats">
                  <div className="stat-card">
                    <Users size={22} />

                    <h3>{members.length}</h3>

                    <p>Total members</p>
                  </div>

                  <div className="stat-card">
                    <AlertCircle size={22} />

                    <h3>{pendingMembers.length}</h3>

                    <p>Pending approval</p>
                  </div>

                  <div className="stat-card">
                    <CheckCircle size={22} />

                    <h3>{approvedMembers.length}</h3>

                    <p>Approved members</p>
                  </div>
                </div>

                <div className="member-toolbar">
                  <div className="member-search">
                    <Search size={17} />

                    <input
                      type="search"
                      placeholder="Search member name or username..."
                      value={memberSearch}
                      onChange={e =>
                        setMemberSearch(e.target.value)
                      }
                    />
                  </div>

                  <select
                    value={memberFilter}
                    onChange={e =>
                      setMemberFilter(e.target.value)
                    }
                    aria-label="Filter members"
                  >
                    <option value="pending">
                      Pending members
                    </option>

                    <option value="approved">
                      Approved members
                    </option>

                    <option value="rejected">
                      Rejected members
                    </option>

                    <option value="all">
                      All members
                    </option>
                  </select>
                </div>

                <div className="member-list-heading">
                  <h3>
                    {memberFilter === 'pending'
                      ? 'Pending registrations'
                      : memberFilter === 'approved'
                        ? 'Approved members'
                        : memberFilter === 'rejected'
                          ? 'Rejected applications'
                          : 'All registered members'}
                  </h3>

                  <span>
                    {filteredMembers.length} members
                  </span>
                </div>

                {filteredMembers.length === 0 ? (
                  <div className="empty-state">
                    <Users size={30} />

                    <h3>No members found</h3>

                    <p>
                      {memberSearch
                        ? 'Try another name or username.'
                        : 'There are no members in this category yet.'}
                    </p>
                  </div>
                ) : (
                  <div className="member-list">
                    {filteredMembers.map(member => {
                      return (
                        <article
                          className="member-card"
                          key={member.id}
                        >
                          <div className="member-avatar">
                            {(member.full_name || 'M')
                              .trim()
                              .charAt(0)
                              .toUpperCase()}
                          </div>

                          <div className="member-info">
                            <h3>
                              {member.full_name || 'Unnamed member'}
                            </h3>

                            <p>
                              {member.username
                                ? `Username: ${member.username}`
                                : 'Username unavailable'}
                            </p>

                            <span
                              className={`member-status status-${member.approval_status}`}
                            >
                              {member.approval_status || 'Unknown'}
                            </span>

                            {member.created_at && (
                              <small>
                                Registered:{' '}
                                {new Date(
                                  member.created_at
                                ).toLocaleDateString()}
                              </small>
                            )}
                          </div>

                          <div className="member-actions">
                            {member.approval_status === 'pending' && (
                              <>
                                <button
                                  className="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    updateMemberStatus(
                                      member.id,
                                      'approved'
                                    )
                                  }
                                >
                                  <CheckCircle size={15} />
                                  Approve
                                </button>

                                <button
                                  className="secondary"
                                  disabled={busy}
                                  onClick={() =>
                                    updateMemberStatus(
                                      member.id,
                                      'rejected'
                                    )
                                  }
                                >
                                  <XCircle size={15} />
                                  Reject
                                </button>
                              </>
                            )}

                            {member.approval_status === 'approved' && (
                              <>
                                <span className="approved-label">
                                  <CheckCircle size={16} />
                                  Approved
                                </span>
                                {member.role !== 'admin' && (
                                  <>
                                    <button
                                      className="secondary"
                                      disabled={busy}
                                      onClick={() => {
                                        setMemberEditError('');
                                        setEditingMember(member);
                                      }}
                                    >
                                      <Pencil size={14} />
                                      Edit
                                    </button>
                                    <button
                                      className="secondary member-deactivate"
                                      disabled={busy}
                                      onClick={() => {
                                        if (
                                          window.confirm(
                                            'Deactivate this member? Their profile and event history will be preserved.'
                                          )
                                        ) {
                                          updateMemberStatus(
                                            member.id,
                                            'rejected',
                                            'Member deactivated. Their account history has been preserved.'
                                          );
                                        }
                                      }}
                                    >
                                      <UserX size={14} />
                                      Deactivate
                                    </button>
                                  </>
                                )}
                              </>
                            )}

                            {member.approval_status === 'rejected' && (
                              <span className="rejected-label">
                                <XCircle size={16} />
                                Rejected
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* EVENT MANAGEMENT */}

            <div className="section-heading">
              <div>
                <p className="eyebrow">
                  YOUR COMMUNITY
                </p>

                <h2>
                  {isAdmin
                    ? 'Manage events'
                    : 'Available events'}
                </h2>
              </div>

              <div className="heading-actions">
                {isAdmin && (
                  <button
                    className={editingEventId ? 'secondary' : 'primary'}
                    onClick={() => {
                      if (editingEventId) {
                        cancelEventEdit();
                        return;
                      }
                      setShowCreate(value => !value);
                    }}
                  >
                    {editingEventId ? <X size={17} /> : <Plus size={17} />}
                    {editingEventId
                      ? 'Cancel edit'
                      : showCreate
                        ? 'Close form'
                        : 'Create event'}
                  </button>
                )}

                <button
                  className="secondary"
                  onClick={refresh}
                  disabled={busy}
                >
                  <RefreshCw size={16} />
                  Refresh
                </button>
              </div>
            </div>

            {/* CREATE EVENT FORM */}

            {showCreate && isAdmin && (
              <form
                className="create-panel"
                onSubmit={saveEvent}
              >
                <h3>{editingEventId ? 'Edit event' : 'Create a new event'}</h3>

                <label>
                  Event name

                  <input
                    required
                    value={newEvent.event_name}
                    onChange={e =>
                      setNewEvent({
                        ...newEvent,
                        event_name: e.target.value
                      })
                    }
                    placeholder="e.g. Christmas Gift Exchange"
                  />
                </label>

                <label>
                  Description

                  <textarea
                    value={newEvent.description}
                    onChange={e =>
                      setNewEvent({
                        ...newEvent,
                        description: e.target.value
                      })
                    }
                    placeholder="Tell members about this event"
                  />
                </label>

                <label>
                  Event date

                  <input
                    type="date"
                    value={newEvent.event_date}
                    onChange={e =>
                      setNewEvent({
                        ...newEvent,
                        event_date: e.target.value
                      })
                    }
                  />
                </label>

                <div className="form-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={cancelEventEdit}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="primary"
                    disabled={busy}
                  >
                    {busy
                      ? 'Saving...'
                      : editingEventId
                        ? 'Save changes'
                        : 'Save event'}
                  </button>
                </div>
              </form>
            )}

            {/* EVENTS */}

            {events.length > 0 ? (
              <div className="event-grid">
                {events.map(event => (
                  <EventCard
                    key={event.id}
                    event={event}
                    joined={joinedIds.includes(event.id)}
                    onJoin={joinEvent}
                    busy={busy || recipientLoading}
                    isAdmin={isAdmin}
                    onChangeStatus={updateStatus}
                    onGenerateAssignments={generateAssignments}
                    onViewAssignments={viewEventAssignments}
                    onViewRecipient={viewMyGiftRecipient}
                    onEditEvent={editEvent}
                    onArchiveEvent={archiveEvent}
                    isGenerating={generatingEventId === event.id}
                    isLoadingRecipient={recipientLoading}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div>
                  <CalendarDays size={30} />
                </div>

                <h3>No events yet</h3>

                <p>
                  {isAdmin
                    ? 'Create the first gift-exchange event to get started.'
                    : 'There are no events available right now. Please check again later.'}
                </p>
              </div>
            )}
          </>
        )}

        <CommunicationCenter
          profile={profile}
          members={members}
          isAdmin={isAdmin}
          messageModalOpen={messageModalOpen}
          onCloseMessageModal={closeMessageModal}
        />

        {/* FOOTER */}

        <footer className="footer">
          <p>
            “It is more blessed to give than to receive.”
            — Acts 20:35
          </p>

          <small>
            Gift of Unity · Wachemo University Evangelical
            Students Union Media Team
          </small>
        </footer>
      </main>

      {/* PRIVATE GIFT RECIPIENT POPUP */}

      {editingMember && (
        <AdminMemberEditModal
          member={editingMember}
          busy={busy}
          error={memberEditError}
          onClose={() => {
            setMemberEditError('');
            setEditingMember(null);
          }}
          onSave={saveMemberDetails}
        />
      )}

      {recipientModal && (
        <div
          className="gift-modal-overlay"
          onClick={() => setRecipientModal(null)}
        >
          <section
            className="gift-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gift-recipient-title"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              className="gift-modal-close"
              onClick={() => setRecipientModal(null)}
              aria-label="Close popup"
            >
              <X size={20} />
            </button>

            <div className="gift-modal-icon">
              {recipientModal.error
                ? <AlertCircle size={36} />
                : <Gift size={36} />}
            </div>

            <p className="eyebrow">
              GIFT OF UNITY
            </p>

            <h2 id="gift-recipient-title">
              {recipientModal.error
                ? 'Recipient not available'
                : 'Your Secret Gift Recipient'}
            </h2>

            {recipientModal.error ? (
              <>
                <p>
                  Could not load the recipient for{' '}
                  <strong>{recipientModal.eventName}</strong>.
                </p>
                <div className="notice" role="alert">
                  {recipientModal.error}
                </div>
              </>
            ) : (
              <>
                <p>
                  Your assigned recipient for{' '}
                  <strong>{recipientModal.eventName}</strong>
                  {' '}is:
                </p>

                <div className="gift-recipient-name">
                  {recipientModal.recipientName}
                </div>

                <p className="gift-secret-message">
                  <Heart size={17} />
                  Keep it secret and spread kindness!
                </p>
              </>
            )}

            <button
              type="button"
              className="gift-modal-done"
              onClick={() => setRecipientModal(null)}
            >
              Close
            </button>
          </section>
        </div>
      )}

      {assignmentError && (
        <div
          className="gift-modal-overlay"
          onClick={() => setAssignmentError('')}
        >
          <section
            className="gift-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="assignment-error-title"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              className="gift-modal-close"
              onClick={() => setAssignmentError('')}
              aria-label="Close assignment error"
            >
              <X size={20} />
            </button>

            <div className="gift-modal-icon">
              <AlertCircle size={36} />
            </div>

            <p className="eyebrow">GIFT OF UNITY</p>
            <h2 id="assignment-error-title">Assignments could not load</h2>
            <div className="notice" role="alert">
              {assignmentError}
            </div>
            <button
              type="button"
              className="gift-modal-done"
              onClick={() => setAssignmentError('')}
            >
              Close
            </button>
          </section>
        </div>
      )}

      {assignmentResult && (
        <div
          className="gift-modal-overlay"
          onClick={() => setAssignmentResult(null)}
        >
          <section
            className="gift-modal assignment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assignment-result-title"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              className="gift-modal-close"
              onClick={() => setAssignmentResult(null)}
              aria-label="Close popup"
            >
              <X size={20} />
            </button>

            <div className="gift-modal-icon">
              <CheckCircle size={36} />
            </div>

            <p className="eyebrow">
              GIFT OF UNITY
            </p>

            <h2 id="assignment-result-title">
              Admin Assignment List
            </h2>

            <p>
              Gift assignments for{' '}
              <strong>{assignmentResult.eventName}</strong>
              {' '}({assignmentResult.participantCount} approved members).
              This list is visible only to administrators.
            </p>

            <div className="assignment-list">
              {assignmentResult.assignments.map(assignment => (
                <div
                  className="assignment-list-row"
                  key={assignment.giver_id}
                >
                  <span>
                    <strong>{assignment.giver_name}</strong>
                    {assignment.giver_username &&
                      ` (@${assignment.giver_username})`}
                  </span>
                  <span className="assignment-list-action">
                    gives to
                  </span>
                  <span>
                    <strong>{assignment.recipient_name}</strong>
                    {assignment.recipient_username &&
                      ` (@${assignment.recipient_username})`}
                  </span>
                </div>
              ))}
            </div>

            <p className="gift-secret-message">
              Members can now view only their own recipient from their dashboard.
            </p>

            <button
              type="button"
              className="gift-modal-done"
              onClick={() => setAssignmentResult(null)}
            >
              Close
            </button>
          </section>
        </div>
      )}

    </div>
  );
}
