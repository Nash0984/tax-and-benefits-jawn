const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const usernameErrorMessage = 'Use 3–32 lowercase letters, numbers, dots, underscores, or hyphens. Start with a letter or number.';

export function bindStaffCreationForm({ form, status, onAttempt, onCreate }) {
  const usernameInput = form.querySelector('#username');
  const usernameError = form.querySelector('#username-error');
  const displayNameInput = form.querySelector('#displayName');
  const inviteEmailInput = form.querySelector('#inviteEmail');
  const roleInput = form.querySelector('#role');
  const verification = form.querySelector('#identityVerified');
  usernameInput.addEventListener('input', () => {
    const valid = !usernameInput.value || usernamePattern.test(usernameInput.value);
    usernameInput.setAttribute('aria-invalid', valid ? 'false' : 'true');
    usernameError.textContent = valid || !usernameInput.value ? '' : usernameErrorMessage;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    onAttempt();
    status.textContent = '';

    if (!usernamePattern.test(usernameInput.value)) {
      usernameInput.setAttribute('aria-invalid', 'true');
      usernameError.textContent = usernameErrorMessage;
      usernameInput.focus();
      return;
    }
    usernameInput.setAttribute('aria-invalid', 'false');
    usernameError.textContent = '';

    const displayName = displayNameInput.value.trim();
    if (!displayName) {
      displayNameInput.setCustomValidity('Enter a display name.');
      displayNameInput.reportValidity();
      displayNameInput.setCustomValidity('');
      return;
    }
    if (!form.reportValidity()) return;

    if (!verification.checked) {
      verification.reportValidity();
      return;
    }

    await onCreate({
      username: usernameInput.value,
      displayName,
      role: roleInput.value,
      inviteEmail: inviteEmailInput.value,
    });
  });

  return {
    reset() {
      form.reset();
      usernameInput.setAttribute('aria-invalid', 'false');
      usernameError.textContent = '';
      status.textContent = '';
    },
    setStatus(message) {
      status.textContent = message;
    },
    setHidden(hidden) {
      form.hidden = hidden;
    },
  };
}
