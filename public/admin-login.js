(function () {
  const loginForm = document.getElementById('loginForm');
  const usernameInput = document.getElementById('adminUsername');
  const passwordInput = document.getElementById('adminPassword');
  const toggleBtn = document.getElementById('togglePasswordBtn');
  const eyeOpenIcon = document.getElementById('eyeOpenIcon');
  const eyeClosedIcon = document.getElementById('eyeClosedIcon');
  const errorEl = document.getElementById('loginError');
  const submitBtn = document.getElementById('loginSubmitBtn');
  const spinnerEl = document.getElementById('loginSpinner');
  const btnLabel = document.getElementById('loginBtnLabel');

  toggleBtn.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    toggleBtn.setAttribute('aria-pressed', String(isPassword));
    toggleBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    eyeOpenIcon.style.display = isPassword ? 'none' : 'block';
    eyeClosedIcon.style.display = isPassword ? 'block' : 'none';
  });

  function setLoading(loading) {
    submitBtn.disabled = loading;
    spinnerEl.style.display = loading ? 'inline-block' : 'none';
    btnLabel.textContent = loading ? 'Signing in...' : 'Log in to Admin Panel';
  }

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.classList.toggle('show', Boolean(msg));
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username) {
      showError('Please enter your admin username.');
      usernameInput.focus();
      return;
    }
    if (!password) {
      showError('Please enter your password.');
      passwordInput.focus();
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(data.error || 'Invalid admin username or password.');
        setLoading(false);
        return;
      }

      window.location.href = '/admin';
    } catch {
      showError('Network error. Please check your connection and try again.');
      setLoading(false);
    }
  });
})();
