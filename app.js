import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, updateProfile } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, getDocs, collection, query, where, orderBy, onSnapshot, addDoc, serverTimestamp, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCpTy4e-kNyBJK-2ZCRDKnsh5-Qw2j7ACE",
  authDomain: "chatwhat-be4ff.firebaseapp.com",
  projectId: "chatwhat-be4ff",
  storageBucket: "chatwhat-be4ff.firebasestorage.app",
  messagingSenderId: "360134161165",
  appId: "1:360134161165:web:9e9b584654e2fae82b3644"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const emojis = ["😀","😂","😍","🥰","😎","😢","😡","👍","👎","🙏","🔥","❤️","💯","🎉","😴","🤔","😅","🤣","😇","🥳","👋","✌️","🤝","💪","🎶","🍕","🍔","☕","🌟","🚀"];

let currentUser = null;
let activeChat = null;
let unsubMessages = null;
let unsubChats = null;

// ── AUTH ──────────────────────────────────────────────

window.switchTab = (tab) => {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  event.target.classList.add("active");
  document.getElementById("loginForm").classList.toggle("hidden", tab !== "login");
  document.getElementById("registerForm").classList.toggle("hidden", tab !== "register");
  hideError();
};

window.register = async () => {
  const name  = document.getElementById("regName").value.trim();
  const email = document.getElementById("regEmail").value.trim();
  const pass  = document.getElementById("regPass").value;
  if (!name || !email || !pass) return showError("Fill all fields");
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name, photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=00a884&color=fff&rounded=true` });
    await setDoc(doc(db, "users", cred.user.uid), {
      uid: cred.user.uid, name, email,
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=00a884&color=fff&rounded=true`,
      online: true, lastSeen: serverTimestamp()
    });
  } catch (e) { showError(e.message); }
};

window.login = async () => {
  const email = document.getElementById("loginEmail").value.trim();
  const pass  = document.getElementById("loginPass").value;
  if (!email || !pass) return showError("Fill all fields");
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) { showError(friendlyError(e.code)); }
};

window.logout = async () => {
  if (currentUser) await updateDoc(doc(db, "users", currentUser.uid), { online: false });
  await signOut(auth);
};

function showError(msg) {
  const el = document.getElementById("authError");
  el.textContent = msg;
  el.classList.remove("hidden");
}
function hideError() { document.getElementById("authError").classList.add("hidden"); }

function friendlyError(code) {
  if (code === "auth/user-not-found") return "No account with this email";
  if (code === "auth/wrong-password") return "Wrong password";
  if (code === "auth/invalid-email") return "Invalid email";
  return "Login failed. Try again.";
}

// ── AUTH STATE ────────────────────────────────────────

onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    await updateDoc(doc(db, "users", user.uid), { online: true }).catch(() => {});
    document.getElementById("authScreen").classList.add("hidden");
    document.getElementById("appScreen").classList.remove("hidden");
    document.getElementById("myAvatar").src = user.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.displayName || "U")}&background=00a884&color=fff&rounded=true`;
    buildEmojiPicker();
    loadChats();
  } else {
    currentUser = null;
    activeChat = null;
    document.getElementById("authScreen").classList.remove("hidden");
    document.getElementById("appScreen").classList.add("hidden");
    if (unsubChats) unsubChats();
    if (unsubMessages) unsubMessages();
  }
});

// ── CHATS LIST ────────────────────────────────────────

function loadChats() {
  if (unsubChats) unsubChats();
  const q = query(collection(db, "chats"), where("members", "array-contains", currentUser.uid));
  unsubChats = onSnapshot(q, snap => {
    const list = document.getElementById("contactList");
    list.innerHTML = "";
    const chats = [];
    snap.forEach(d => chats.push({ id: d.id, ...d.data() }));
    chats.sort((a, b) => (b.lastTime?.seconds || 0) - (a.lastTime?.seconds || 0));
    chats.forEach(chat => {
      const otherId = chat.members.find(m => m !== currentUser.uid);
      const other = chat.memberInfo?.[otherId];
      if (!other) return;
      const li = document.createElement("li");
      li.className = "contact-item" + (activeChat?.id === chat.id ? " active" : "");
      li.onclick = () => openChat(chat.id, otherId, other);
      li.innerHTML = `
        <img src="${other.avatar}" class="avatar" alt="${other.name}"/>
        <div class="info">
          <div class="name">${other.name}</div>
          <div class="last-msg">${chat.lastMsg || "Tap to chat"}</div>
        </div>
        <div class="meta">
          <span class="time">${chat.lastTime ? formatTime(chat.lastTime.toDate()) : ""}</span>
        </div>`;
      list.appendChild(li);
    });
  });
}

// ── OPEN CHAT ─────────────────────────────────────────

async function openChat(chatId, otherId, otherInfo) {
  if (unsubMessages) unsubMessages();
  activeChat = { id: chatId, otherId, otherInfo };

  document.getElementById("welcomeScreen").classList.add("hidden");
  document.getElementById("chatWindow").classList.remove("hidden");

  // Header
  document.getElementById("chatHeader").innerHTML = `
    <img src="${otherInfo.avatar}" class="avatar"/>
    <div class="info">
      <div class="name">${otherInfo.name}</div>
      <div class="status" id="otherStatus">loading...</div>
    </div>`;

  // Live online status
  onSnapshot(doc(db, "users", otherId), snap => {
    const data = snap.data();
    const statusEl = document.getElementById("otherStatus");
    if (statusEl) statusEl.innerHTML = data?.online
      ? `<span class="online-dot"></span>online`
      : `last seen ${data?.lastSeen ? formatTime(data.lastSeen.toDate()) : "recently"}`;
  });

  // Messages
  const q = query(collection(db, "chats", chatId, "messages"), orderBy("time"));
  unsubMessages = onSnapshot(q, snap => {
    const container = document.getElementById("messages");
    container.innerHTML = "";
    let lastDate = "";
    snap.forEach(d => {
      const msg = d.data();
      const msgDate = msg.time ? msg.time.toDate().toDateString() : "";
      if (msgDate && msgDate !== lastDate) {
        lastDate = msgDate;
        const div = document.createElement("div");
        div.className = "date-divider";
        div.innerHTML = `<span>${formatDate(msg.time.toDate())}</span>`;
        container.appendChild(div);
      }
      const row = document.createElement("div");
      row.className = `msg-row ${msg.from === currentUser.uid ? "sent" : "received"}`;
      row.innerHTML = `<div class="bubble">${escHtml(msg.text)}<span class="ts">${msg.time ? formatTime(msg.time.toDate()) : ""}</span></div>`;
      container.appendChild(row);
    });
    container.scrollTop = container.scrollHeight;
  });

  // Highlight active
  document.querySelectorAll(".contact-item").forEach(el => el.classList.remove("active"));
  document.getElementById("msgInput").focus();
}

// ── SEND MESSAGE ──────────────────────────────────────

window.sendMessage = async () => {
  const input = document.getElementById("msgInput");
  const text = input.value.trim();
  if (!text || !activeChat) return;
  input.value = "";

  await addDoc(collection(db, "chats", activeChat.id, "messages"), {
    text, from: currentUser.uid, time: serverTimestamp()
  });

  await updateDoc(doc(db, "chats", activeChat.id), {
    lastMsg: text, lastTime: serverTimestamp()
  });
};

window.handleKey = (e) => { if (e.key === "Enter") sendMessage(); };

// ── SEARCH USERS ──────────────────────────────────────

window.toggleSearch = () => {
  const bar = document.getElementById("searchBar");
  bar.classList.toggle("hidden");
  if (!bar.classList.contains("hidden")) document.getElementById("searchInput").focus();
  else {
    document.getElementById("searchResults").classList.add("hidden");
    document.getElementById("searchInput").value = "";
  }
};

window.searchUsers = async () => {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const resultsEl = document.getElementById("searchResults");
  if (!q) { resultsEl.classList.add("hidden"); return; }

  const snap = await getDocs(collection(db, "users"));
  const results = [];
  snap.forEach(d => {
    const u = d.data();
    if (u.uid !== currentUser.uid && (u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))) {
      results.push(u);
    }
  });

  resultsEl.innerHTML = "";
  if (!results.length) {
    resultsEl.innerHTML = `<div style="padding:12px 14px;color:#8696a0;font-size:0.85rem;">No users found</div>`;
  } else {
    results.forEach(u => {
      const div = document.createElement("div");
      div.className = "search-result-item";
      div.innerHTML = `
        <img src="${u.avatar}" class="avatar"/>
        <div class="info">
          <div class="name">${u.name}</div>
          <div class="email">${u.email}</div>
        </div>`;
      div.onclick = () => startChatWith(u);
      resultsEl.appendChild(div);
    });
  }
  resultsEl.classList.remove("hidden");
};

async function startChatWith(otherUser) {
  // Check if chat already exists
  const q = query(collection(db, "chats"), where("members", "array-contains", currentUser.uid));
  const snap = await getDocs(q);
  let existingId = null;
  snap.forEach(d => {
    const data = d.data();
    if (data.members.includes(otherUser.uid)) existingId = d.id;
  });

  let chatId = existingId;
  if (!chatId) {
    const myInfo = {
      name: currentUser.displayName || "Me",
      avatar: currentUser.photoURL || `https://ui-avatars.com/api/?name=Me&background=00a884&color=fff&rounded=true`
    };
    const ref = await addDoc(collection(db, "chats"), {
      members: [currentUser.uid, otherUser.uid],
      memberInfo: {
        [currentUser.uid]: myInfo,
        [otherUser.uid]: { name: otherUser.name, avatar: otherUser.avatar }
      },
      lastMsg: "", lastTime: serverTimestamp()
    });
    chatId = ref.id;
  }

  // Close search
  document.getElementById("searchBar").classList.add("hidden");
  document.getElementById("searchResults").classList.add("hidden");
  document.getElementById("searchInput").value = "";

  openChat(chatId, otherUser.uid, { name: otherUser.name, avatar: otherUser.avatar });
}

// ── EMOJI ─────────────────────────────────────────────

function buildEmojiPicker() {
  const picker = document.getElementById("emojiPicker");
  picker.innerHTML = "";
  emojis.forEach(em => {
    const span = document.createElement("span");
    span.textContent = em;
    span.onclick = () => {
      document.getElementById("msgInput").value += em;
      document.getElementById("msgInput").focus();
    };
    picker.appendChild(span);
  });
}

window.toggleEmoji = () => document.getElementById("emojiPicker").classList.toggle("hidden");

document.addEventListener("click", e => {
  const picker = document.getElementById("emojiPicker");
  const btn = document.getElementById("emojiBtn");
  if (picker && btn && !picker.contains(e.target) && !btn.contains(e.target)) {
    picker.classList.add("hidden");
  }
});

// ── HELPERS ───────────────────────────────────────────

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDate(date) {
  const today = new Date();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString();
}

function escHtml(t) {
  return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
