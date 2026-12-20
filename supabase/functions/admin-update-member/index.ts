import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders
  });
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return respond(405, { error: 'Method not allowed.' });
  }

  const authorization = request.headers.get('Authorization');
  const token = authorization?.replace(/^Bearer\s+/i, '');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return respond(500, { error: 'Supabase function credentials are not configured.' });
  }

  if (!token) {
    return respond(401, { error: 'A valid signed-in admin session is required.' });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const { data: userResult, error: userError } =
    await adminClient.auth.getUser(token);

  if (userError || !userResult.user) {
    return respond(401, { error: 'Your session is invalid or expired.' });
  }

  const { data: adminProfile, error: adminProfileError } =
    await adminClient
      .from('profiles')
      .select('role,approval_status')
      .eq('id', userResult.user.id)
      .maybeSingle();

  if (adminProfileError) {
    return respond(500, { error: adminProfileError.message });
  }

  if (
    adminProfile?.role !== 'admin' ||
    adminProfile.approval_status !== 'approved'
  ) {
    return respond(403, { error: 'Only approved admins can edit members.' });
  }

  let parsedInput: unknown;
  try {
    parsedInput = await request.json();
  } catch {
    return respond(400, { error: 'Request body must be valid JSON.' });
  }

  if (!isJsonObject(parsedInput)) {
    return respond(400, { error: 'Request body must be a JSON object.' });
  }

  const input = parsedInput;
  const memberId =
    typeof input.member_id === 'string' ? input.member_id : '';
  const fullName =
    typeof input.full_name === 'string' ? input.full_name.trim() : '';
  const username =
    typeof input.username === 'string'
      ? input.username.trim().toLowerCase()
      : '';

  if (
    !memberId ||
    fullName.length < 1 ||
    fullName.length > 100 ||
    !/^[a-z0-9_.]{3,30}$/.test(username)
  ) {
    return respond(400, {
      error: 'Enter a full name (1–100 characters) and a valid username (3–30 letters, numbers, dots, or underscores).'
    });
  }

  if (memberId === userResult.user.id) {
    return respond(400, { error: 'You cannot edit your own admin account here.' });
  }

  const { data: member, error: memberError } = await adminClient
    .from('profiles')
    .select('id,role,approval_status,username,full_name')
    .eq('id', memberId)
    .maybeSingle();

  if (memberError) {
    return respond(500, { error: memberError.message });
  }

  if (
    !member ||
    member.role !== 'member' ||
    member.approval_status !== 'approved'
  ) {
    return respond(404, { error: 'Approved member was not found.' });
  }

  const { data: usernameOwner, error: usernameError } = await adminClient
    .from('profiles')
    .select('id')
    .eq('username', username)
    .neq('id', memberId)
    .maybeSingle();

  if (usernameError) {
    return respond(500, { error: usernameError.message });
  }

  if (usernameOwner) {
    return respond(409, { error: 'That username is already in use.' });
  }

  const { data: authResult, error: authLookupError } =
    await adminClient.auth.admin.getUserById(memberId);

  if (authLookupError || !authResult.user) {
    return respond(
      500,
      { error: authLookupError?.message || 'Member auth account was not found.' }
    );
  }

  const oldUser = authResult.user;
  const newAuthEmail = `${username}@example.com`;
  const { error: authUpdateError } =
    await adminClient.auth.admin.updateUserById(memberId, {
      email: newAuthEmail,
      email_confirm: true,
      user_metadata: {
        ...oldUser.user_metadata,
        full_name: fullName,
        username
      }
    });

  if (authUpdateError) {
    return respond(400, { error: authUpdateError.message });
  }

  const { error: profileUpdateError } = await adminClient
    .from('profiles')
    .update({ full_name: fullName, username })
    .eq('id', memberId);

  if (profileUpdateError) {
    const { error: rollbackError } =
      await adminClient.auth.admin.updateUserById(memberId, {
        email: oldUser.email,
        email_confirm: Boolean(oldUser.email_confirmed_at),
        user_metadata: oldUser.user_metadata
      });

    return respond(500, {
      error: rollbackError
        ? `${profileUpdateError.message} Auth rollback failed: ${rollbackError.message}`
        : profileUpdateError.message
    });
  }

  return respond(200, {
    member: {
      id: memberId,
      full_name: fullName,
      username
    }
  });
});
