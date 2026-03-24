(() => {
  const passwordInput = document.getElementById("password");
  const showPasswordToggle = document.getElementById("showPassword");

  if (!passwordInput || !showPasswordToggle) return;

  const loginForm = passwordInput.form;

  const syncPasswordVisibility = () => {
    const isVisible = Boolean(showPasswordToggle.checked);
    passwordInput.type = isVisible ? "text" : "password";
    showPasswordToggle.setAttribute("aria-label", isVisible ? "Hide password" : "Show password");
  };

  showPasswordToggle.addEventListener("change", syncPasswordVisibility);

  if (loginForm) {
    loginForm.addEventListener("submit", () => {
      const submitButton = loginForm.querySelector('button[type="submit"], input[type="submit"]');
      if (!submitButton || submitButton.disabled) return;

      submitButton.disabled = true;
      if (submitButton.tagName === "BUTTON") {
        submitButton.dataset.originalText = submitButton.textContent || "";
        submitButton.textContent = "Signing in...";
      }
    });
  }

  syncPasswordVisibility();
})();
