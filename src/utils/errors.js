export function readableError(error) {
  if (!error) return 'Something went wrong. Please try again.';
  if (
    error.code === 'over_email_send_rate_limit' ||
    /email rate limit exceeded/i.test(error.message || '')
  ) {
    return 'Supabase has reached its signup-email limit. Confirm email must be off and saved; a limit from earlier attempts can remain temporarily. Wait for the limit to reset, then check Authentication → Users before retrying.';
  }
  if (
    error.code === '23505' &&
    /profiles_username_unique/i.test(error.message || '')
  ) {
    return 'That username is already taken. Please choose another one.';
  }
  if (error.code === '23505') return 'You have already joined this event.';
  if (error.code === '42501') return 'You do not have permission to do this. Check your account approval and database policies.';
  return error.message || 'Something went wrong. Please try again.';
}
