import { db, requireDb } from "./supabase.js?v=20270101002";

const USERNAME_DOMAIN = "users.popn-score-manager.local";
const clean = (value) => String(value || "").trim();
async function usernameToEmail(username) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean(username)));
  const hex = [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `u_${hex}@${USERNAME_DOMAIN}`;
}

function registrationError(error) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    /user already registered|already been registered|already exists|email address already in use|email already registered/.test(
      message,
    )
  )
    return new Error("このユーザー名はすでに使用されています。別のユーザー名を入力してください。");
  if (code === "weak_password" || /password.*(weak|short|least)/.test(message))
    return new Error("パスワードが条件を満たしていません。8文字以上のパスワードを設定してください。");
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    /rate limit|too many requests/.test(message)
  )
    return new Error("短時間に登録操作が集中しています。しばらくしてからもう一度お試しください。");
  return new Error("新規登録に失敗しました。入力内容を確認して、もう一度お試しください。");
}

function loginError(error) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  if (code === "invalid_credentials" || /invalid login credentials/.test(message))
    return new Error("ユーザー名またはパスワードが違います。");
  if (code === "over_request_rate_limit" || /rate limit|too many requests/.test(message))
    return new Error("短時間にログイン操作が集中しています。しばらくしてからもう一度お試しください。");
  if (error?.name === "AuthRetryableFetchError" || /failed to fetch|load failed|network/.test(message))
    return new Error("通信できませんでした。通信状況を確認して、もう一度お試しください。");
  return new Error("ログインできませんでした。時間をおいて、もう一度お試しください。");
}

function validUsername(username) {
  const name = clean(username);
  if (!name || Array.from(name).length > 32) throw new Error("ユーザー名は1～32文字で入力してください。");
  return name;
}

function requireValidPassword(password) {
  if (String(password || "").length < 8) throw new Error("パスワードは8文字以上で入力してください。");
}

export async function register(username, password) {
  const client = requireDb(),
    name = validUsername(username);
  requireValidPassword(password);
  const { data, error } = await client.auth.signUp({
    email: await usernameToEmail(name),
    password,
    options: { data: { username: name } },
  });
  if (error) throw registrationError(error);
  return data;
}

export async function login(username, password) {
  const client = requireDb();
  const { data, error } = await client.auth.signInWithPassword({ email: await usernameToEmail(username), password });
  if (error) throw loginError(error);
  return data;
}

export async function logout() {
  if (!db) return;
  const { error } = await db.auth.signOut();
  if (error) throw error;
}

// Reads the signed-in session saved on this device (no server round trip while it is valid).
// The database still checks the token on every request.
export async function currentUser() {
  if (!db) return null;
  const { data } = await db.auth.getSession();
  return data.session?.user || null;
}
// True only when the server definitively rejects the saved session (deleted account,
// signed out from another device). Network failures return false.
export async function discardRejectedSession() {
  if (!db) return false;
  const { data, error } = await db.auth.getUser();
  if (data?.user || ![401, 403].includes(Number(error?.status))) return false;
  await db.auth.signOut({ scope: "local" });
  return true;
}

export async function changeUsername(username) {
  const client = requireDb(),
    name = validUsername(username);
  const { error } = await client.rpc("change_my_username", {
    p_username: name,
    p_login_email: await usernameToEmail(name),
  });
  if (error) throw error;
  return name;
}

export async function changePassword(password) {
  requireValidPassword(password);
  const { error } = await requireDb().auth.updateUser({ password });
  if (error) throw error;
}

export async function loadMyProfile(userId = null) {
  const id = userId || (await currentUser())?.id;
  if (!id) return null;
  const client = requireDb(),
    full = await client
      .from("profiles")
      .select(
        "username,poptomo_id,poptomo_public,theme,default_level,official_popn_class,highest_clear_public,popn_class_public,rival_scores_public,rival_medals_public",
      )
      .eq("id", id)
      .single();
  if (!full.error) return full.data;
  if (!["42703", "PGRST204"].includes(full.error.code)) throw full.error;
  const fallback = await client
    .from("profiles")
    .select("username,poptomo_id,poptomo_public,theme,default_level")
    .eq("id", id)
    .single();
  if (!fallback.error) return { ...fallback.data, official_popn_class: null };
  if (!["42703", "PGRST204"].includes(fallback.error.code)) throw fallback.error;
  const legacy = await client.from("profiles").select("username,poptomo_id,poptomo_public,theme").eq("id", id).single();
  if (legacy.error) throw legacy.error;
  return { ...legacy.data, default_level: null, official_popn_class: null };
}

// The user list reads this column; its name dates from when the value came from the official site.
export async function savePopnClass(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error("ポップンクラスの値が不正です。");
  const user = await currentUser();
  if (!user) throw new Error("ログインが必要です。");
  const { error } = await requireDb().from("profiles").update({ official_popn_class: n }).eq("id", user.id);
  if (error) throw error;
  return n;
}

export async function saveDisplayPreferences(values) {
  const user = await currentUser();
  if (!user) return false;
  const update = {};
  if (values.theme !== undefined) update.theme = values.theme === "dark" ? "dark" : "light";
  if (values.defaultLevel !== undefined)
    update.default_level = values.defaultLevel === "ALL" ? null : Number(values.defaultLevel);
  const { error } = await requireDb().from("profiles").update(update).eq("id", user.id);
  if (error) throw error;
  return true;
}

// Deletes the signed-in account and everything linked to it. The database checks the password.
export async function deleteMyAccount(password) {
  const { error } = await requireDb().rpc("delete_my_account", { p_password: password });
  if (error) throw error;
}

// Signs out on this device only; the server no longer knows a deleted account.
export async function forgetSession() {
  const { error } = await requireDb().auth.signOut({ scope: "local" });
  if (error) throw error;
}

export function onAuthChange(callback) {
  if (!db) return () => {};
  const { data } = db.auth.onAuthStateChange((event) => {
    if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
    callback(event);
  });
  return () => data.subscription.unsubscribe();
}
