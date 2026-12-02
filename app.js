import {
  watchAuth,
  signInWithGoogle,
  registerWithEmail,
  signInWithEmail,
  resetPassword,
  signOutUser,
  auth,
  Units,
  Legacy,
} from "./db.js";
import { el } from "./utils.js";
import { renderDashboardTab } from "./dashboard.js";
import { renderUnitsTab } from "./units-tenants.js";
import { renderPaymentsTab } from "./payments.js";
import { renderExpensesTab } from "./expenses.js";

// Logomark: a roofline that resolves into a checkmark (rent confirmed paid),
// over a ledger line with a "paid" dot — ties the house + bookkeeping concept
// together instead of a generic initials monogram.
const BRAND_MARK_SVG = `
<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M9 29 L32 12 L55 29" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="15" y="29" width="34" height="24" rx="2" stroke="currentColor" stroke-width="4"/>
  <line x1="21" y1="38" x2="38" y2="38" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
  <line x1="21" y1="46" x2="32" y2="46" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
  <circle cx="42.5" cy="46" r="3.4" fill="var(--paid)"/>
</svg>`;

const TABS = [
  { id: "dashboard", label: "Dashboard", render: renderDashboardTab },
  { id: "units", label: "Units & tenants", render: renderUnitsTab },
  { id: "payments", label: "Payments", render: renderPaymentsTab },
  { id: "expenses", label: "Expenses", render: renderExpensesTab },
];

let activeTab = "dashboard";

function toast(message, isError = false) {
  const node = el("div", { class: `toast ${isError ? "toast-error" : ""}` }, message);
  document.getElementById("toast-root").appendChild(node);
  requestAnimationFrame(() => node.classList.add("toast-visible"));
  setTimeout(() => {
    node.classList.remove("toast-visible");
    setTimeout(() => node.remove(), 300);
  }, 3200);
}

function buildCtx(contentEl) {
  return {
    toast,
    refreshTab: () => renderActiveTab(contentEl),
  };
}

function renderActiveTab(contentEl) {
  const tab = TABS.find((t) => t.id === activeTab);
  const ctx = buildCtx(contentEl);
  tab.render(contentEl, ctx).catch((e) => {
    console.error(e);
    toast("Something went wrong loading this tab.", true);
  });
}

function renderNav(navEl, contentEl) {
  navEl.innerHTML = "";
  for (const tab of TABS) {
    const btn = el(
      "button",
      {
        class: `nav-btn ${tab.id === activeTab ? "nav-btn-active" : ""}`,
        onclick: () => {
          activeTab = tab.id;
          renderNav(navEl, contentEl);
          renderActiveTab(contentEl);
        },
      },
      tab.label
    );
    navEl.appendChild(btn);
  }
}

function renderApp(user) {
  const root = document.getElementById("app-root");
  root.innerHTML = "";

  const sidebar = el("nav", { class: "sidebar" }, [
    el("div", { class: "brand" }, [
      el("div", { class: "brand-mark", html: BRAND_MARK_SVG }),
      el("div", { class: "brand-name" }, "Tenant Ledger"),
    ]),
  ]);
  const navList = el("div", { class: "nav-list" });
  sidebar.appendChild(navList);
  sidebar.appendChild(
    el("div", { class: "sidebar-footer" }, [
      el("div", { class: "user-email" }, user.email || ""),
      el(
        "button",
        { class: "btn btn-quiet btn-sm", onclick: () => signOutUser() },
        "Sign out"
      ),
    ])
  );

  const bannerSlot = el("div", { class: "banner-slot" });
  const content = el("main", { class: "content" });
  root.appendChild(sidebar);
  root.appendChild(el("div", { class: "main-col" }, [bannerSlot, content]));

  renderNav(navList, content);
  renderActiveTab(content);
  maybeOfferImport(bannerSlot, content);
}

// If this account is empty but ledger data from before accounts existed is readable
// (only possible for the owner UID set in firestore.rules), offer to import it.
async function maybeOfferImport(slot, content) {
  try {
    const mine = await Units.list();
    if (mine.length > 0) return;
    const legacyCount = await Legacy.countUnits();
    if (legacyCount === 0) return;

    const importBtn = el("button", { class: "btn btn-sm" }, "Import my data");
    const banner = el("div", { class: "import-banner" }, [
      el(
        "span",
        {},
        "Found ledger data saved before accounts were added. Import it into this account?"
      ),
      importBtn,
      el(
        "button",
        { class: "btn btn-quiet btn-sm", onclick: () => banner.remove() },
        "Not now"
      ),
    ]);
    importBtn.addEventListener("click", async () => {
      importBtn.disabled = true;
      importBtn.textContent = "Importing…";
      try {
        const total = await Legacy.importAll();
        banner.remove();
        toast(`Imported ${total} records.`);
        renderActiveTab(content);
      } catch (e) {
        console.error(e);
        importBtn.disabled = false;
        importBtn.textContent = "Import my data";
        toast("Import failed — check the console for details.", true);
      }
    });
    slot.appendChild(banner);
  } catch (e) {
    console.warn("Import check skipped:", e);
  }
}

// ---------- Sign-in / create account ----------
function friendlyAuthError(e) {
  switch (e?.code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead — or use Google if that's how you signed up.";
    case "auth/invalid-email":
      return "That doesn't look like a valid email address.";
    case "auth/weak-password":
      return "Password must be 6 characters or more";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. If you signed up with Google, use the Google button instead.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/operation-not-allowed":
      return "This sign-in method isn't enabled yet in the Firebase console (Authentication → Sign-in method).";
    case "auth/unauthorized-domain":
      return "This site's domain isn't authorized in Firebase (Authentication → Settings → Authorized domains).";
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in popup. Allow popups for this site and try again.";
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "";
    default:
      return `Something went wrong (${e?.code || "unknown error"}).`;
  }
}

function renderSignIn(mode = "signin") {
  const root = document.getElementById("app-root");
  root.innerHTML = "";
  const isRegister = mode === "register";

  const message = el("div", { class: "auth-message" });
  const showMessage = (text, ok = false) => {
    message.textContent = text;
    message.className = `auth-message ${text ? (ok ? "auth-ok" : "auth-error") : ""}`;
  };

  const email = el("input", {
    type: "email",
    name: "email",
    placeholder: "Email address",
    autocomplete: "email",
    required: "required",
  });
  const password = el("input", {
    type: "password",
    name: "password",
    placeholder: isRegister ? "Create a password (6+ characters)" : "Password",
    autocomplete: isRegister ? "new-password" : "current-password",
    required: "required",
  });
  if (isRegister) {
    // Custom message instead of the browser's default length warning.
    const checkLength = () =>
      password.setCustomValidity(
        password.value.length < 6 ? "Password must be 6 characters or more" : ""
      );
    password.addEventListener("input", checkLength);
    checkLength();
  }
  const confirm = el("input", {
    type: "password",
    name: "confirm",
    placeholder: "Confirm password",
    autocomplete: "new-password",
    required: "required",
  });

  const submit = el("button", { type: "submit", class: "btn auth-submit" },
    isRegister ? "Create account" : "Sign in");

  const form = el("form", { class: "auth-form" }, [
    email,
    password,
    ...(isRegister ? [confirm] : []),
    submit,
  ]);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showMessage("");
    if (isRegister && password.value !== confirm.value) {
      showMessage("Passwords don't match.");
      return;
    }
    submit.disabled = true;
    try {
      if (isRegister) await registerWithEmail(email.value.trim(), password.value);
      else await signInWithEmail(email.value.trim(), password.value);
      // watchAuth takes over from here
    } catch (err) {
      showMessage(friendlyAuthError(err));
      submit.disabled = false;
    }
  });

  const googleBtn = el(
    "button",
    {
      type: "button",
      class: "btn btn-quiet auth-google",
      onclick: async () => {
        showMessage("");
        try {
          await signInWithGoogle();
        } catch (err) {
          console.error(err);
          showMessage(friendlyAuthError(err));
        }
      },
    },
    "Continue with Google"
  );

  const forgot = el(
    "button",
    {
      type: "button",
      class: "btn-link auth-link",
      onclick: async () => {
        if (!email.value.trim()) {
          showMessage("Enter your email address above first.");
          return;
        }
        try {
          await resetPassword(email.value.trim());
          showMessage("If an account exists for that email, a reset link is on its way.", true);
        } catch (err) {
          showMessage(friendlyAuthError(err));
        }
      },
    },
    "Forgot password?"
  );

  const toggle = el(
    "button",
    {
      type: "button",
      class: "btn-link auth-link",
      onclick: () => renderSignIn(isRegister ? "signin" : "register"),
    },
    isRegister ? "Already have an account? Sign in" : "New here? Create an account"
  );

  root.appendChild(
    el("div", { class: "signin-screen" }, [
      el("div", { class: "signin-card" }, [
        el("div", { class: "brand-mark brand-mark-lg", html: BRAND_MARK_SVG }),
        el("h1", {}, "Tenant Ledger"),
        el("p", {}, isRegister ? "Create your account" : "Sign in to your ledger"),
        form,
        message,
        el("div", { class: "auth-divider" }, el("span", {}, "or")),
        googleBtn,
        el("div", { class: "auth-links" }, isRegister ? [toggle] : [forgot, toggle]),
      ]),
    ])
  );
}

watchAuth((user) => {
  if (user) renderApp(user);
  else renderSignIn();
});

// expose for debugging in the console if needed
window.__auth = auth;
