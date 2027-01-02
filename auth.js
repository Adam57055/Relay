(() => {
  const dialog = document.querySelector("#account-dialog");
  if (!dialog) return;

  let client = null;
  let mode = "login";
  let currentUser = null;

  dialog.innerHTML = `
    <span class="eyebrow">RELAY ACCOUNT</span>
    <h2 id="account-title">Welcome to Relay.</h2>
    <p id="auth-description">Sign in to your workspace or create an account.</p>
    <form id="relay-auth-form">
      <label class="form-field" id="auth-name-wrap" hidden>Full name
        <input name="full_name" autocomplete="name" maxlength="100" placeholder="Your name">
      </label>
      <label class="form-field">Email
        <input name="email" type="email" autocomplete="email" required placeholder="you@example.com">
      </label>
      <label class="form-field">Password
        <input name="password" type="password" autocomplete="current-password" minlength="8" required placeholder="At least 8 characters">
      </label>
      <p id="auth-message" role="status" aria-live="polite"></p>
      <div class="dialog-actions">
        <button type="button" class="close" id="auth-switch">Create account</button>
        <button type="submit" class="close" id="auth-submit">Sign in</button>
      </div>
    </form>
    <div class="dialog-actions" style="margin-top:12px">
      <button type="button" class="close" id="auth-delete-chats" hidden>Delete saved chats</button>
      <button type="button" class="close" id="auth-signout" hidden>Sign out</button>
      <button type="button" class="close" id="auth-close">Close</button>
    </div>`;

  const form = dialog.querySelector("#relay-auth-form");
  const nameWrap = dialog.querySelector("#auth-name-wrap");
  const message = dialog.querySelector("#auth-message");
  const submit = dialog.querySelector("#auth-submit");
  const switchButton = dialog.querySelector("#auth-switch");
  const signout = dialog.querySelector("#auth-signout");
  const deleteChats = dialog.querySelector("#auth-delete-chats");
  const description = dialog.querySelector("#auth-description");

  function showMessage(text, error = false) {
    message.textContent = text;
    message.style.color = error ? "#ff9b82" : "var(--muted, #bdb1a8)";
  }

  function renderUser(user) {
    currentUser = user || null;
    const isPermanentUser = !!user && !user.is_anonymous;
    const profileLabel = document.querySelector("#relay-profile-label");
    if (profileLabel) profileLabel.textContent = isPermanentUser
      ? (user.user_metadata?.full_name || user.email || "Account")
      : "guest";
    document.querySelectorAll("[data-account-open]").forEach(button => {
      button.textContent = isPermanentUser ? (user.email || "Account") : "Login / Sign up";
      button.setAttribute("aria-label", isPermanentUser ? "Account settings" : "Login or sign up");
    });
    const logoutButton = document.querySelector("#relay-logout");
    if (logoutButton) logoutButton.hidden = !isPermanentUser;
    const loginLink = document.querySelector("#relay-login");
    if (loginLink) loginLink.hidden = isPermanentUser;
    if (isPermanentUser) {
      dialog.querySelector("#account-title").textContent = "Your Relay account";
      description.textContent = user.email || "You are signed in.";
      form.hidden = true;
      switchButton.hidden = true;
      signout.hidden = false;
      deleteChats.hidden = false;
      showMessage("Signed in successfully.");
    } else {
      dialog.querySelector("#account-title").textContent = "Welcome to Relay.";
      description.textContent = user?.is_anonymous
        ? "You are using Relay as a guest. Create an account to keep your workspace across devices."
        : "Sign in to your workspace or create an account.";
      form.hidden = false;
      switchButton.hidden = false;
      signout.hidden = !user;
      deleteChats.hidden = !user;
      setMode("login");
      if (user?.is_anonymous) showMessage("Guest mode is active. You can use Relay without signing up.");
    }
  }

  function setMode(next) {
    mode = next;
    const signup = mode === "signup";
    nameWrap.hidden = !signup;
    nameWrap.querySelector("input").required = signup;
    form.querySelector('[name="password"]').autocomplete = signup ? "new-password" : "current-password";
    submit.textContent = signup ? "Create account" : "Sign in";
    switchButton.textContent = signup ? "Back to sign in" : "Create account";
    showMessage("");
  }

  switchButton.addEventListener("click", () => setMode(mode === "login" ? "signup" : "login"));
  dialog.querySelector("#auth-close").addEventListener("click", () => dialog.close());

  async function initialize() {
    try {
      if (!window.supabase?.createClient) throw new Error("Supabase client library did not load. Refresh and try again.");
      const response = await fetch("/api/supabase-config", { cache: "no-store" });
      const config = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(config.error || "Could not load Supabase configuration.");
      if (window.RelayData) {
        await window.RelayData.ready();
        client = window.RelayData.client;
      } else {
        client = window.supabase.createClient(config.url, config.key);
      }
      if (!client) throw new Error("Could not initialize Relay storage.");
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      renderUser(data.session?.user || null);
      client.auth.onAuthStateChange((_event, session) => renderUser(session?.user || null));
    } catch (error) {
      showMessage(error.message || "Supabase could not be initialized.", true);
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!client) return showMessage("Supabase is still connecting. Please try again in a moment.", true);
    const data = new FormData(form);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    submit.disabled = true;
    showMessage(mode === "signup" ? "Creating your account…" : "Signing in…");
    try {
      if (mode === "signup") {
        const fullName = String(data.get("full_name") || "").trim();
        const guestUser = currentUser?.is_anonymous;
        let result;
        if (guestUser) {
          // Link credentials to the current guest identity so its saved chats keep the same owner_id.
          result = await client.auth.updateUser({
            email, password, data: { full_name: fullName }
          });
        } else {
          result = await client.auth.signUp({
            email, password,
            options: { data: { full_name: fullName } }
          });
        }
        if (result.error) throw result.error;
        if (guestUser) {
          renderUser(result.data.user);
          showMessage("Your guest workspace is now linked to your account. Confirm your email if prompted.");
        } else if (!result.data.session) {
          showMessage("Account created. Check your email for the confirmation link, then return here to sign in.");
        } else {
          renderUser(result.data.user);
          showMessage("Account created and signed in.");
        }
      } else {
        const guestChats = currentUser?.is_anonymous && window.RelayData
          ? await window.RelayData.exportCurrentConversations() : [];
        const result = await client.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        if (guestChats.length && window.RelayData) {
          await window.RelayData.importConversations(guestChats);
          window.dispatchEvent(new CustomEvent("relay:cloud-history-imported"));
        }
        renderUser(result.data.user);
        showMessage(guestChats.length
          ? "Signed in. Your guest conversations were copied into this account."
          : "Signed in successfully.");
      }
    } catch (error) {
      showMessage(error.message || "Authentication failed. Please try again.", true);
    } finally {
      submit.disabled = false;
    }
  });

  deleteChats.addEventListener("click", async () => {
    if (!client || !window.RelayData) return;
    if (!window.confirm("Permanently delete all conversations saved in this Relay workspace? This cannot be undone.")) return;
    deleteChats.disabled = true;
    showMessage("Deleting saved conversations…");
    try {
      await window.RelayData.deleteAllConversations();
      localStorage.removeItem("relay-conversations-v2");
      window.dispatchEvent(new CustomEvent("relay:delete-local-history"));
      showMessage("Saved conversations deleted.");
    } catch (error) {
      showMessage(error.message || "Could not delete saved conversations.", true);
    } finally {
      deleteChats.disabled = false;
    }
  });

  signout.addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) showMessage(error.message, true);
    else showMessage("You have signed out.");
  });

  const workspaceLogout = document.querySelector("#relay-logout");
  if (workspaceLogout) {
    workspaceLogout.addEventListener("click", async () => {
      if (!client) return;
      workspaceLogout.disabled = true;
      workspaceLogout.textContent = "Logging out…";
      const { error } = await client.auth.signOut();
      workspaceLogout.disabled = false;
      if (error) {
        workspaceLogout.textContent = "Log out";
        alert("Could not log out: " + error.message);
        return;
      }
      workspaceLogout.textContent = "Log out";
    });
  }

  document.querySelectorAll("[data-account-open]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser) renderUser(currentUser);
      else setMode("login");
    });
  });

  initialize();
})();