export const invitationNameMessage = 'Enter a display name using letters and spaces only (maximum 100 characters).';
export const normalizeInvitationName = value => value.trim().replace(/\s+/gu, ' ');
export const validInvitationName = value => value.length <= 100 && /^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u.test(value);
