const appMain = document.getElementById("appMain");

const authView = document.getElementById("authView");
const chatView = document.getElementById("chatView");

const loginPage = document.getElementById("loginPage");
const registerPage = document.getElementById("registerPage");
const recoveryPage = document.getElementById("recoveryPage");

const loginNameInput = document.getElementById("loginName");
const loginPasswordInput = document.getElementById("loginPassword");
const loginBtn = document.getElementById("loginBtn");

const openRegisterBtn = document.getElementById("openRegisterBtn");
const openRecoveryBtn = document.getElementById("openRecoveryBtn");
const backToLoginFromRegisterBtn = document.getElementById("backToLoginFromRegisterBtn");
const backToLoginFromRecoveryBtn = document.getElementById("backToLoginFromRecoveryBtn");

const registerNameInput = document.getElementById("registerName");
const registerPasswordInput = document.getElementById("registerPassword");
const secretQuestionSelect = document.getElementById("secretQuestion");
const secretAnswerInput = document.getElementById("secretAnswer");
const registerBtn = document.getElementById("registerBtn");

const recoverNameInput = document.getElementById("recoverName");
const recoverQuestionInput = document.getElementById("recoverQuestion");
const recoverAnswerInput = document.getElementById("recoverAnswer");
const recoverPasswordInput = document.getElementById("recoverPassword");
const recoverBtn = document.getElementById("recoverBtn");

const openChatTabBtn = document.getElementById("openChatTabBtn");
const openProfileTabBtn = document.getElementById("openProfileTabBtn");
const chatTab = document.getElementById("chatTab");
const profileTab = document.getElementById("profileTab");

const currentUser = document.getElementById("currentUser");
const currentAvatar = document.getElementById("currentAvatar");
const profileAvatarPreview = document.getElementById("profileAvatarPreview");
const profileUsername = document.getElementById("profileUsername");

const changeUserBtn = document.getElementById("changeUserBtn");
const clearUserBtn = document.getElementById("clearUserBtn");

const avatarInput = document.getElementById("avatarInput");
const uploadAvatarBtn = document.getElementById("uploadAvatarBtn");

const roomSelect = document.getElementById("roomSelect");

const log = document.getElementById("log");
const textInput = document.getElementById("text");
const sendBtn = document.getElementById("send");

const imageInput = document.getElementById("imageInput");
const sendImageBtn = document.getElementById("sendImageBtn");

const avatarModal = document.getElementById("avatarModal");
const avatarModalImage = document.getElementById("avatarModalImage");
const avatarModalBackdrop = document.getElementById("avatarModalBackdrop");
const closeAvatarModalBtn = document.getElementById("closeAvatarModalBtn");

let username = sessionStorage.getItem("chat_username") || "";
let userId = sessionStorage.getItem("chat_user_id") || "";
let avatar = sessionStorage.getItem("chat_avatar") || "";
let sessionVersion = sessionStorage.getItem("chat_session_version") || "";
let currentRoom = sessionStorage.getItem("chat_room") || "Флуд";

let ws;
let sessionCheckInterval = null;
let recoveryQuestionTimer = null;

async function getJsonSafe(response) {
  const text = await response.text();

  try {
    return JSON.parse(text);
  } catch {
    return { error: text || "Некорректный ответ сервера" };
  }
}

function showLoginPage() {
  loginPage.classList.remove("hidden");
  registerPage.classList.add("hidden");
  recoveryPage.classList.add("hidden");
  loginNameInput.focus();
}

function showRegisterPage() {
  loginPage.classList.add("hidden");
  registerPage.classList.remove("hidden");
  recoveryPage.classList.add("hidden");
  registerNameInput.focus();
}

function showRecoveryPage() {
  loginPage.classList.add("hidden");
  registerPage.classList.add("hidden");
  recoveryPage.classList.remove("hidden");
  recoverNameInput.focus();
}

function showAuthView() {
  authView.classList.remove("hidden");
  chatView.classList.add("hidden");
  appMain.classList.add("auth-mode");
  appMain.classList.remove("chat-mode");
}

function showChatView() {
  authView.classList.add("hidden");
  chatView.classList.remove("hidden");
  appMain.classList.remove("auth-mode");
  appMain.classList.add("chat-mode");
}

function showChatTab() {
  chatTab.classList.remove("hidden");
  profileTab.classList.add("hidden");
  openChatTabBtn.classList.add("active-tab-btn");
  openProfileTabBtn.classList.remove("active-tab-btn");
}

function showProfileTab() {
  chatTab.classList.add("hidden");
  profileTab.classList.remove("hidden");
  openChatTabBtn.classList.remove("active-tab-btn");
  openProfileTabBtn.classList.add("active-tab-btn");
}

async function loadSecretQuestions() {
  const response = await fetch("/secret-questions");
  const data = await getJsonSafe(response);

  if (!response.ok || !Array.isArray(data.questions)) {
    alert(data.error || "Не удалось загрузить список секретных вопросов");
    return;
  }

  secretQuestionSelect.innerHTML = "";

  data.questions.forEach((question) => {
    const option = document.createElement("option");
    option.value = question;
    option.textContent = question;
    secretQuestionSelect.appendChild(option);
  });
}

function updateCurrentAvatar() {
  const value = avatar || "";
  currentAvatar.src = value;
  profileAvatarPreview.src = value;
}

function updateProfileInfo() {
  currentUser.textContent = username;
  profileUsername.textContent = username;
  updateCurrentAvatar();
}

function clearSessionData() {
  sessionStorage.removeItem("chat_username");
  sessionStorage.removeItem("chat_user_id");
  sessionStorage.removeItem("chat_avatar");
  sessionStorage.removeItem("chat_session_version");

  username = "";
  userId = "";
  avatar = "";
  sessionVersion = "";
}

function showChat() {
  showChatView();
  showChatTab();
  roomSelect.value = currentRoom;
  updateProfileInfo();
  textInput.focus();
}

function logout(showMessage = false, message = "Вы вышли из аккаунта") {
  clearSessionData();
  log.innerHTML = "";
  updateProfileInfo();
  stopSessionCheck();
  showAuthView();
  showLoginPage();

  if (showMessage) {
    alert(message);
  }
}

function handleInvalidSession(message = "Сессия недействительна. Войдите заново.") {
  logout(true, message);
}

function openAvatarModal(src) {
  if (!src) return;
  avatarModalImage.src = src;
  avatarModal.classList.remove("hidden");
}

function closeAvatarModal() {
  avatarModal.classList.add("hidden");
  avatarModalImage.src = "";
}

async function fetchWithSession(url, options = {}) {
  const opts = { ...options };

  if (!opts.headers) {
    opts.headers = {};
  }

  const isJsonRequest =
    opts.method &&
    opts.method !== "GET" &&
    opts.body &&
    !(opts.body instanceof FormData);

  if (isJsonRequest) {
    opts.headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, opts);
  const data = await getJsonSafe(response);

  if (response.status === 401 && data.error && data.error.includes("Сессия недействительна")) {
    handleInvalidSession(data.error);
    return { response, data, invalidSession: true };
  }

  return { response, data, invalidSession: false };
}

function connectWebSocket() {
  ws = new WebSocket(`ws://${location.host}`);

  ws.onopen = () => {
    console.log("WebSocket connected");
  };

  ws.onclose = () => {
    console.log("WebSocket disconnected");
    setTimeout(connectWebSocket, 1000);
  };

  ws.onerror = (error) => {
    console.log("WebSocket error", error);
  };

  ws.onmessage = (event) => {
    let data;

    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    if (data.type === "message") {
      if (data.payload.room === currentRoom) {
        renderMessage(data.payload);
      }
    }

    if (data.type === "rename") {
      if (String(data.payload.userId) === String(userId)) {
        username = data.payload.newName;
        sessionStorage.setItem("chat_username", username);
        updateProfileInfo();
      }

      loadHistory();
    }

    if (data.type === "avatar") {
      if (String(data.payload.userId) === String(userId)) {
        avatar = data.payload.avatar || "";
        sessionStorage.setItem("chat_avatar", avatar);
        updateProfileInfo();
      }

      loadHistory();
    }

    if (data.type === "force-logout") {
      if (String(data.payload.userId) === String(userId)) {
        handleInvalidSession(data.payload.reason || "Сессия завершена. Войдите заново.");
      }
    }
  };
}

function startSessionCheck() {
  stopSessionCheck();

  if (!userId || sessionVersion === "") {
    return;
  }

  sessionCheckInterval = setInterval(async () => {
    const { response, invalidSession } = await fetchWithSession(
      `/session-check?userId=${encodeURIComponent(userId)}&sessionVersion=${encodeURIComponent(sessionVersion)}`
    );

    if (invalidSession) return;

    if (!response.ok) {
      console.log("Проверка сессии не выполнена");
    }
  }, 5000);
}

function stopSessionCheck() {
  if (sessionCheckInterval) {
    clearInterval(sessionCheckInterval);
    sessionCheckInterval = null;
  }
}

function renderMessage(msg) {
  const isOwn = String(msg.userId) === String(userId);

  const wrapper = document.createElement("div");
  wrapper.className = `message ${isOwn ? "own" : "other"}`;

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  const avatarImg = document.createElement("img");
  avatarImg.className = "message-avatar clickable-avatar";
  avatarImg.src = msg.avatar || "";
  avatarImg.alt = "avatar";
  avatarImg.addEventListener("click", () => openAvatarModal(msg.avatar || ""));

  const body = document.createElement("div");
  body.className = "message-body";

  const header = document.createElement("div");
  header.className = "message-header";

  const author = document.createElement("span");
  author.textContent = msg.user || "Пользователь";

  const time = document.createElement("span");
  time.className = "message-time";
  time.textContent = new Date(msg.time).toLocaleTimeString();

  header.appendChild(author);
  header.appendChild(time);
  body.appendChild(header);

  if (msg.text) {
    const text = document.createElement("div");
    text.className = "message-text";
    text.textContent = msg.text;
    body.appendChild(text);
  }

  if (msg.image) {
    const image = document.createElement("img");
    image.className = "message-image";
    image.src = msg.image;
    image.alt = "image";
    body.appendChild(image);
  }

  bubble.appendChild(avatarImg);
  bubble.appendChild(body);
  wrapper.appendChild(bubble);
  log.appendChild(wrapper);

  log.scrollTop = log.scrollHeight;
}

async function loadHistory() {
  const response = await fetch(`/messages?room=${encodeURIComponent(currentRoom)}`);
  const data = await getJsonSafe(response);

  if (!response.ok) {
    alert(data.error || "Не удалось загрузить сообщения");
    return;
  }

  log.innerHTML = "";
  data.forEach(renderMessage);
}

async function loadProfile() {
  if (!userId || sessionVersion === "") return;

  const { response, data, invalidSession } = await fetchWithSession(
    `/profile?userId=${encodeURIComponent(userId)}&sessionVersion=${encodeURIComponent(sessionVersion)}`
  );

  if (invalidSession) return;
  if (!response.ok) return;

  username = data.username;
  avatar = data.avatar || "";
  sessionVersion = String(data.sessionVersion ?? sessionVersion);

  sessionStorage.setItem("chat_username", username);
  sessionStorage.setItem("chat_avatar", avatar);
  sessionStorage.setItem("chat_session_version", sessionVersion);

  updateProfileInfo();
}

async function register() {
  const name = registerNameInput.value.trim();
  const password = registerPasswordInput.value.trim();
  const secretQuestion = secretQuestionSelect.value;
  const secretAnswer = secretAnswerInput.value.trim();

  if (!name || !password || !secretQuestion || !secretAnswer) {
    alert("Заполните все поля регистрации");
    return;
  }

  const response = await fetch("/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      username: name,
      password,
      secretQuestion,
      secretAnswer
    })
  });

  const data = await getJsonSafe(response);

  if (!response.ok) {
    alert(data.error || "Ошибка регистрации");
    return;
  }

  alert("Регистрация прошла успешно");

  registerNameInput.value = "";
  registerPasswordInput.value = "";
  secretAnswerInput.value = "";

  loginNameInput.value = name;
  loginPasswordInput.focus();

  showLoginPage();
}

async function login() {
  const name = loginNameInput.value.trim();
  const password = loginPasswordInput.value.trim();

  if (!name || !password) {
    alert("Введите имя и пароль");
    return;
  }

  const response = await fetch("/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      username: name,
      password
    })
  });

  const data = await getJsonSafe(response);

  if (!response.ok) {
    alert(data.error || "Ошибка входа");
    return;
  }

  userId = String(data.userId);
  username = data.username;
  avatar = data.avatar || "";
  sessionVersion = String(data.sessionVersion ?? 0);

  sessionStorage.setItem("chat_user_id", userId);
  sessionStorage.setItem("chat_username", username);
  sessionStorage.setItem("chat_avatar", avatar);
  sessionStorage.setItem("chat_session_version", sessionVersion);

  loginPasswordInput.value = "";
  showChat();
  startSessionCheck();
  await loadHistory();
}

async function updateRecoveryQuestion() {
  const usernameValue = recoverNameInput.value.trim();

  recoverQuestionInput.value = "";

  if (!usernameValue) {
    return;
  }

  const response = await fetch(`/recovery-question?username=${encodeURIComponent(usernameValue)}`);
  const data = await getJsonSafe(response);

  if (!response.ok) {
    return;
  }

  recoverQuestionInput.value = data.question || "";
}

async function recoverPassword() {
  const usernameValue = recoverNameInput.value.trim();
  const secretAnswer = recoverAnswerInput.value.trim();
  const newPassword = recoverPasswordInput.value.trim();

  if (!usernameValue || !secretAnswer || !newPassword) {
    alert("Заполните все поля для восстановления пароля");
    return;
  }

  if (!recoverQuestionInput.value.trim()) {
    alert("Пользователь не найден или секретный вопрос не загружен");
    return;
  }

  const response = await fetch("/recover-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      username: usernameValue,
      secretAnswer,
      newPassword
    })
  });

  const data = await getJsonSafe(response);

  if (!response.ok) {
    alert(data.error || "Не удалось восстановить пароль");
    return;
  }

  recoverNameInput.value = "";
  recoverQuestionInput.value = "";
  recoverAnswerInput.value = "";
  recoverPasswordInput.value = "";

  alert("Пароль успешно изменён");
  showLoginPage();
}

function sendMessage() {
  const text = textInput.value.trim();

  if (!userId || !text) return;

  if (!ws || ws.readyState !== WebSocket.OPEN) {
    alert("Соединение с сервером не установлено");
    return;
  }

  ws.send(
    JSON.stringify({
      userId,
      text,
      room: currentRoom,
      sessionVersion
    })
  );

  textInput.value = "";
  textInput.focus();
}

async function uploadAvatar() {
  if (!userId || sessionVersion === "") {
    alert("Сначала выполните вход");
    return;
  }

  const file = avatarInput.files[0];
  if (!file) {
    alert("Выберите изображение");
    return;
  }

  const formData = new FormData();
  formData.append("avatar", file);
  formData.append("userId", userId);
  formData.append("sessionVersion", sessionVersion);

  const { response, data, invalidSession } = await fetchWithSession("/upload-avatar", {
    method: "POST",
    body: formData
  });

  if (invalidSession) return;

  if (!response.ok) {
    alert(data.error || "Ошибка загрузки аватара");
    return;
  }

  avatar = data.avatar || "";
  sessionStorage.setItem("chat_avatar", avatar);
  updateProfileInfo();
  avatarInput.value = "";
  await loadHistory();
}

async function sendImage() {
  if (!userId || sessionVersion === "") {
    alert("Сначала выполните вход");
    return;
  }

  const file = imageInput.files[0];
  if (!file) {
    alert("Выберите изображение");
    return;
  }

  const formData = new FormData();
  formData.append("image", file);
  formData.append("userId", userId);
  formData.append("room", currentRoom);
  formData.append("sessionVersion", sessionVersion);

  const { response, data, invalidSession } = await fetchWithSession("/upload-image", {
    method: "POST",
    body: formData
  });

  if (invalidSession) return;

  if (!response.ok) {
    alert(data.error || "Ошибка загрузки изображения");
    return;
  }

  imageInput.value = "";
}

async function changeName() {
  const newName = prompt("Введите новое имя пользователя", username);

  if (!newName) return;

  const trimmedName = newName.trim();
  if (!trimmedName || trimmedName === username) return;

  const { response, data, invalidSession } = await fetchWithSession("/change-name", {
    method: "POST",
    body: JSON.stringify({
      userId,
      newName: trimmedName,
      sessionVersion
    })
  });

  if (invalidSession) return;

  if (!response.ok) {
    alert(data.error || "Не удалось изменить имя");
    return;
  }

  username = trimmedName;
  sessionStorage.setItem("chat_username", username);
  updateProfileInfo();

  await loadHistory();
}

connectWebSocket();

loginBtn.addEventListener("click", login);
registerBtn.addEventListener("click", register);
recoverBtn.addEventListener("click", recoverPassword);

openRegisterBtn.addEventListener("click", showRegisterPage);
openRecoveryBtn.addEventListener("click", showRecoveryPage);
backToLoginFromRegisterBtn.addEventListener("click", showLoginPage);
backToLoginFromRecoveryBtn.addEventListener("click", showLoginPage);

openChatTabBtn.addEventListener("click", showChatTab);
openProfileTabBtn.addEventListener("click", showProfileTab);

loginNameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") login();
});

loginPasswordInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") login();
});

registerPasswordInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") register();
});

recoverPasswordInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") recoverPassword();
});

textInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") sendMessage();
});

recoverNameInput.addEventListener("input", () => {
  if (recoveryQuestionTimer) {
    clearTimeout(recoveryQuestionTimer);
  }

  recoveryQuestionTimer = setTimeout(() => {
    updateRecoveryQuestion();
  }, 300);
});

changeUserBtn.addEventListener("click", changeName);
clearUserBtn.addEventListener("click", () => logout());

uploadAvatarBtn.addEventListener("click", uploadAvatar);
sendImageBtn.addEventListener("click", sendImage);
sendBtn.addEventListener("click", sendMessage);

roomSelect.addEventListener("change", async () => {
  currentRoom = roomSelect.value;
  sessionStorage.setItem("chat_room", currentRoom);
  await loadHistory();
});

currentAvatar.addEventListener("click", () => openAvatarModal(avatar));
profileAvatarPreview.addEventListener("click", () => openAvatarModal(avatar));
avatarModalBackdrop.addEventListener("click", closeAvatarModal);
closeAvatarModalBtn.addEventListener("click", closeAvatarModal);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !avatarModal.classList.contains("hidden")) {
    closeAvatarModal();
  }
});

async function init() {
  await loadSecretQuestions();

  if (username && userId && sessionVersion !== "") {
    showChat();
    startSessionCheck();
    await loadProfile();
  } else {
    showAuthView();
    showLoginPage();
  }

  await loadHistory();
}

init();