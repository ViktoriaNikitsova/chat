const db = require("./db");
const express = require("express");
const cors = require("cors");
const WebSocket = require("ws");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const bcrypt = require("bcrypt");

const { buildFIX } = require("./fixEngine");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

const PORT = 3000;
const SALT_ROUNDS = 10;
const MAX_LOGIN_ATTEMPTS = 5;

const SECRET_QUESTIONS = [
  "Любимая книга",
  "Имя питомца",
  "Любимый фильм",
  "Любимый школьный предмет",
  "Любимый цвет",
  "Имя лучшего друга детства",
  "Город рождения",
  "Любимое время года",
  "Любимое блюдо",
  "Любимый праздник"
];

const uploadsRoot = path.join(__dirname, "uploads");
const avatarsDir = path.join(uploadsRoot, "avatars");
const imagesDir = path.join(uploadsRoot, "images");

ensureDir(uploadsRoot);
ensureDir(avatarsDir);
ensureDir(imagesDir);

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function normalizeAnswer(value) {
  return String(value || "").trim().toLowerCase();
}

function getLockMinutes(lockLevel) {
  return Math.max(1, lockLevel) * 5;
}

function isAllowedQuestion(question) {
  return SECRET_QUESTIONS.includes(question);
}

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
];

function imageFileFilter(req, file, cb) {
  if (!allowedMimeTypes.includes(file.mimetype)) {
    return cb(new Error("Разрешены только изображения jpg, png, webp, gif"));
  }
  cb(null, true);
}

const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, avatarsDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".png";
    cb(null, `avatar_${Date.now()}${ext}`);
  }
});

const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, imagesDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".png";
    cb(null, `image_${Date.now()}${ext}`);
  }
});

const uploadAvatar = multer({
  storage: avatarStorage,
  fileFilter: imageFileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }
});

const uploadImage = multer({
  storage: imageStorage,
  fileFilter: imageFileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }
});

function sendAuthError(res) {
  return res.status(401).json({ error: "Сессия недействительна. Войдите заново." });
}

function checkSession(userId, sessionVersion, callback) {
  if (!userId || sessionVersion === undefined || sessionVersion === null || sessionVersion === "") {
    callback({ ok: false });
    return;
  }

  db.get(
    "SELECT id, sessionVersion FROM users WHERE id = ?",
    [userId],
    (err, user) => {
      if (err) {
        console.error("Ошибка проверки сессии:", err);
        callback({ ok: false, serverError: true });
        return;
      }

      if (!user) {
        callback({ ok: false });
        return;
      }

      if (Number(user.sessionVersion) !== Number(sessionVersion)) {
        callback({ ok: false });
        return;
      }

      callback({ ok: true, user });
    }
  );
}

function forceLogoutUser(userId, reason = "Пароль был изменён. Войдите заново.") {
  broadcast(
    JSON.stringify({
      type: "force-logout",
      payload: { userId: String(userId), reason }
    })
  );
}

app.get("/secret-questions", (req, res) => {
  res.json({ questions: SECRET_QUESTIONS });
});

app.get("/messages", (req, res) => {
  const room = String(req.query.room || "").trim();

  let query = `
    SELECT
      messages.id,
      messages.userId,
      users.username AS user,
      users.avatar AS avatar,
      messages.text,
      messages.room,
      messages.time,
      messages.image
    FROM messages
    LEFT JOIN users ON users.id = messages.userId
  `;
  const params = [];

  if (room) {
    query += " WHERE messages.room = ?";
    params.push(room);
  }

  query += " ORDER BY messages.id ASC";

  db.all(query, params, (err, rows) => {
    if (err) {
      console.error("Ошибка /messages:", err);
      return res.status(500).json({ error: "Ошибка базы данных" });
    }

    res.json(rows);
  });
});

app.get("/profile", (req, res) => {
  const userId = String(req.query.userId || "").trim();
  const sessionVersion = String(req.query.sessionVersion || "").trim();

  checkSession(userId, sessionVersion, (result) => {
    if (result.serverError) {
      return res.status(500).json({ error: "Ошибка базы данных" });
    }

    if (!result.ok) {
      return sendAuthError(res);
    }

    db.get(
      "SELECT id, username, avatar, sessionVersion FROM users WHERE id = ?",
      [userId],
      (err, user) => {
        if (err) {
          console.error("Ошибка /profile:", err);
          return res.status(500).json({ error: "Ошибка базы данных" });
        }

        if (!user) {
          return res.status(404).json({ error: "Пользователь не найден" });
        }

        res.json(user);
      }
    );
  });
});

app.get("/recovery-question", (req, res) => {
  const username = String(req.query.username || "").trim();

  if (!username) {
    return res.status(400).json({ error: "Введите имя пользователя" });
  }

  db.get(
    "SELECT secretQuestion FROM users WHERE username = ?",
    [username],
    (err, user) => {
      if (err) {
        console.error("Ошибка /recovery-question:", err);
        return res.status(500).json({ error: "Ошибка сервера" });
      }

      if (!user) {
        return res.status(404).json({ error: "Пользователь не существует" });
      }

      res.json({ question: user.secretQuestion });
    }
  );
});

app.post("/register", async (req, res) => {
  try {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "").trim();
    const secretQuestion = String(req.body.secretQuestion || "").trim();
    const secretAnswer = String(req.body.secretAnswer || "").trim();

    if (!username || !password || !secretQuestion || !secretAnswer) {
      return res.status(400).json({
        error: "Заполните имя, пароль, секретный вопрос и ответ"
      });
    }

    if (username.length < 3) {
      return res.status(400).json({
        error: "Имя пользователя должно быть не короче 3 символов"
      });
    }

    if (password.length < 4) {
      return res.status(400).json({
        error: "Пароль должен быть не короче 4 символов"
      });
    }

    if (!isAllowedQuestion(secretQuestion)) {
      return res.status(400).json({
        error: "Выбран некорректный секретный вопрос"
      });
    }

    db.get(
      "SELECT id FROM users WHERE username = ?",
      [username],
      async (findErr, existingUser) => {
        if (findErr) {
          console.error("Ошибка поиска пользователя при регистрации:", findErr);
          return res.status(500).json({ error: "Ошибка сервера" });
        }

        if (existingUser) {
          return res.status(400).json({ error: "Пользователь уже существует" });
        }

        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
        const secretAnswerHash = await bcrypt.hash(
          normalizeAnswer(secretAnswer),
          SALT_ROUNDS
        );

        db.run(
          `
            INSERT INTO users
            (username, passwordHash, avatar, secretQuestion, secretAnswerHash, sessionVersion)
            VALUES (?, ?, ?, ?, ?, 0)
          `,
          [username, passwordHash, "", secretQuestion, secretAnswerHash],
          function (insertErr) {
            if (insertErr) {
              console.error("Ошибка /register:", insertErr);
              return res.status(500).json({
                error: "Не удалось зарегистрировать пользователя"
              });
            }

            res.json({ status: "ok" });
          }
        );
      }
    );
  } catch (error) {
    console.error("Критическая ошибка /register:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post("/login", (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "").trim();

  if (!username || !password) {
    return res.status(400).json({ error: "Введите имя и пароль" });
  }

  db.get(
    "SELECT * FROM users WHERE username = ?",
    [username],
    async (err, user) => {
      if (err) {
        console.error("Ошибка /login:", err);
        return res.status(500).json({ error: "Ошибка сервера" });
      }

      if (!user) {
        return res.status(404).json({ error: "Пользователь не существует" });
      }

      const now = Date.now();
      const lockUntilTime = user.lockUntil ? new Date(user.lockUntil).getTime() : null;

      if (lockUntilTime && lockUntilTime > now) {
        const minutesLeft = Math.ceil((lockUntilTime - now) / 60000);
        return res.status(423).json({
          error: `Вход временно заблокирован. Попробуйте снова через ${minutesLeft} мин.`
        });
      }

      const passwordOk = await bcrypt.compare(password, user.passwordHash);

      if (!passwordOk) {
        const newFailedAttempts = (user.failedAttempts || 0) + 1;

        if (newFailedAttempts >= MAX_LOGIN_ATTEMPTS) {
          const newLockLevel = (user.lockLevel || 0) + 1;
          const lockMinutes = getLockMinutes(newLockLevel);
          const newLockUntil = new Date(
            Date.now() + lockMinutes * 60 * 1000
          ).toISOString();

          db.run(
            `
              UPDATE users
              SET failedAttempts = 0, lockUntil = ?, lockLevel = ?
              WHERE id = ?
            `,
            [newLockUntil, newLockLevel, user.id],
            (updateErr) => {
              if (updateErr) {
                console.error("Ошибка обновления блокировки:", updateErr);
                return res.status(500).json({ error: "Ошибка сервера" });
              }

              return res.status(423).json({
                error: `Пароль неверный. Вход заблокирован на ${lockMinutes} мин.`
              });
            }
          );
          return;
        }

        db.run(
          "UPDATE users SET failedAttempts = ? WHERE id = ?",
          [newFailedAttempts, user.id],
          (updateErr) => {
            if (updateErr) {
              console.error("Ошибка обновления попыток входа:", updateErr);
              return res.status(500).json({ error: "Ошибка сервера" });
            }

            return res.status(401).json({
              error: `Пароль неверный. Осталось попыток: ${MAX_LOGIN_ATTEMPTS - newFailedAttempts}`
            });
          }
        );
        return;
      }

      db.run(
        "UPDATE users SET failedAttempts = 0, lockUntil = NULL WHERE id = ?",
        [user.id],
        (updateErr) => {
          if (updateErr) {
            console.error("Ошибка сброса попыток:", updateErr);
            return res.status(500).json({ error: "Ошибка сервера" });
          }

          res.json({
            status: "ok",
            userId: user.id,
            username: user.username,
            avatar: user.avatar || "",
            sessionVersion: user.sessionVersion || 0
          });
        }
      );
    }
  );
});

app.post("/recover-password", (req, res) => {
  const username = String(req.body.username || "").trim();
  const secretAnswer = String(req.body.secretAnswer || "").trim();
  const newPassword = String(req.body.newPassword || "").trim();

  if (!username || !secretAnswer || !newPassword) {
    return res.status(400).json({
      error: "Введите имя пользователя, ответ на вопрос и новый пароль"
    });
  }

  if (newPassword.length < 4) {
    return res.status(400).json({
      error: "Новый пароль должен быть не короче 4 символов"
    });
  }

  db.get(
    "SELECT * FROM users WHERE username = ?",
    [username],
    async (err, user) => {
      if (err) {
        console.error("Ошибка /recover-password:", err);
        return res.status(500).json({ error: "Ошибка сервера" });
      }

      if (!user) {
        return res.status(404).json({ error: "Пользователь не существует" });
      }

      const answerOk = await bcrypt.compare(
        normalizeAnswer(secretAnswer),
        user.secretAnswerHash
      );

      if (!answerOk) {
        return res.status(401).json({
          error: "Неверный ответ на секретный вопрос"
        });
      }

      const newPasswordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
      const newSessionVersion = Number(user.sessionVersion || 0) + 1;

      db.run(
        `
          UPDATE users
          SET passwordHash = ?, failedAttempts = 0, lockUntil = NULL, lockLevel = 0, sessionVersion = ?
          WHERE id = ?
        `,
        [newPasswordHash, newSessionVersion, user.id],
        (updateErr) => {
          if (updateErr) {
            console.error("Ошибка обновления пароля:", updateErr);
            return res.status(500).json({ error: "Ошибка сервера" });
          }

          forceLogoutUser(user.id, "Пароль был изменён. Выполните вход заново.");

          res.json({ status: "ok", message: "Пароль успешно изменён" });
        }
      );
    }
  );
});

app.post("/change-name", (req, res) => {
  const userId = String(req.body.userId || "").trim();
  const newName = String(req.body.newName || "").trim();
  const sessionVersion = String(req.body.sessionVersion || "").trim();

  checkSession(userId, sessionVersion, (result) => {
    if (result.serverError) {
      return res.status(500).json({ error: "Ошибка базы данных" });
    }

    if (!result.ok) {
      return sendAuthError(res);
    }

    if (!newName) {
      return res.status(400).json({ error: "Введите корректное имя" });
    }

    if (newName.length < 3) {
      return res.status(400).json({
        error: "Имя пользователя должно быть не короче 3 символов"
      });
    }

    db.get(
      "SELECT id FROM users WHERE username = ? AND id != ?",
      [newName, userId],
      (findErr, existingUser) => {
        if (findErr) {
          console.error("Ошибка проверки нового имени:", findErr);
          return res.status(500).json({ error: "Ошибка сервера" });
        }

        if (existingUser) {
          return res.status(400).json({
            error: "Пользователь с таким именем уже существует"
          });
        }

        db.run(
          "UPDATE users SET username = ? WHERE id = ?",
          [newName, userId],
          function (err) {
            if (err) {
              console.error("Ошибка /change-name:", err);
              return res.status(500).json({ error: "Ошибка базы данных" });
            }

            if (this.changes === 0) {
              return res.status(404).json({ error: "Пользователь не найден" });
            }

            broadcast(
              JSON.stringify({
                type: "rename",
                payload: { userId, newName }
              })
            );

            res.json({ status: "ok" });
          }
        );
      }
    );
  });
});

app.post("/upload-avatar", (req, res) => {
  uploadAvatar.single("avatar")(req, res, (uploadErr) => {
    if (uploadErr) {
      console.error("Ошибка загрузки аватара:", uploadErr);
      return res.status(400).json({
        error: uploadErr.message || "Ошибка загрузки файла"
      });
    }

    const userId = String(req.body.userId || "").trim();
    const sessionVersion = String(req.body.sessionVersion || "").trim();

    checkSession(userId, sessionVersion, (result) => {
      if (result.serverError) {
        return res.status(500).json({ error: "Ошибка базы данных" });
      }

      if (!result.ok) {
        return sendAuthError(res);
      }

      if (!req.file) {
        return res.status(400).json({ error: "Не удалось загрузить аватар" });
      }

      const avatarPath = `/uploads/avatars/${req.file.filename}`;

      db.run(
        "UPDATE users SET avatar = ? WHERE id = ?",
        [avatarPath, userId],
        function (err) {
          if (err) {
            console.error("Ошибка /upload-avatar:", err);
            return res.status(500).json({ error: "Ошибка базы данных" });
          }

          if (this.changes === 0) {
            return res.status(404).json({ error: "Пользователь не найден" });
          }

          broadcast(
            JSON.stringify({
              type: "avatar",
              payload: { userId, avatar: avatarPath }
            })
          );

          res.json({
            status: "ok",
            avatar: avatarPath
          });
        }
      );
    });
  });
});

app.post("/upload-image", (req, res) => {
  uploadImage.single("image")(req, res, (uploadErr) => {
    if (uploadErr) {
      console.error("Ошибка загрузки изображения:", uploadErr);
      return res.status(400).json({
        error: uploadErr.message || "Ошибка загрузки файла"
      });
    }

    const userId = String(req.body.userId || "").trim();
    const room = String(req.body.room || "Флуд").trim();
    const sessionVersion = String(req.body.sessionVersion || "").trim();

    checkSession(userId, sessionVersion, (result) => {
      if (result.serverError) {
        return res.status(500).json({ error: "Ошибка базы данных" });
      }

      if (!result.ok) {
        return sendAuthError(res);
      }

      if (!req.file) {
        return res.status(400).json({ error: "Не удалось загрузить изображение" });
      }

      const imagePath = `/uploads/images/${req.file.filename}`;
      const time = new Date().toISOString();

      db.get(
        "SELECT username, avatar FROM users WHERE id = ?",
        [userId],
        (err, userRow) => {
          if (err) {
            console.error("Ошибка поиска пользователя при /upload-image:", err);
            return res.status(500).json({ error: "Ошибка базы данных" });
          }

          if (!userRow) {
            return res.status(404).json({ error: "Пользователь не найден" });
          }

          db.run(
            "INSERT INTO messages (userId, text, room, time, image) VALUES (?, ?, ?, ?, ?)",
            [userId, "", room, time, imagePath],
            function (insertErr) {
              if (insertErr) {
                console.error("Ошибка вставки изображения в messages:", insertErr);
                return res.status(500).json({ error: "Ошибка базы данных" });
              }

              const msg = {
                userId,
                user: userRow.username,
                text: "",
                room,
                time,
                image: imagePath,
                avatar: userRow.avatar || ""
              };

              const fix = buildFIX(msg);
              console.log("FIX:", fix);

              broadcast(JSON.stringify({ type: "message", payload: msg }));

              res.json({ status: "ok", message: msg });
            }
          );
        }
      );
    });
  });
});

app.post("/messages", (req, res) => {
  const userId = String(req.body.userId || "").trim();
  const text = String(req.body.text || "").trim();
  const room = String(req.body.room || "Флуд").trim();
  const sessionVersion = String(req.body.sessionVersion || "").trim();

  checkSession(userId, sessionVersion, (result) => {
    if (result.serverError) {
      return res.status(500).json({ error: "Ошибка базы данных" });
    }

    if (!result.ok) {
      return sendAuthError(res);
    }

    if (!text) {
      return res.status(400).json({ error: "Введите текст сообщения" });
    }

    const time = new Date().toISOString();

    db.get(
      "SELECT username, avatar FROM users WHERE id = ?",
      [userId],
      (err, userRow) => {
        if (err) {
          console.error("Ошибка /messages POST:", err);
          return res.status(500).json({ error: "Ошибка базы данных" });
        }

        if (!userRow) {
          return res.status(404).json({ error: "Пользователь не найден" });
        }

        db.run(
          "INSERT INTO messages (userId, text, room, time, image) VALUES (?, ?, ?, ?, ?)",
          [userId, text, room, time, ""],
          function (insertErr) {
            if (insertErr) {
              console.error("Ошибка вставки текстового сообщения:", insertErr);
              return res.status(500).json({ error: "Ошибка базы данных" });
            }

            const msg = {
              userId,
              user: userRow.username,
              text,
              room,
              time,
              image: "",
              avatar: userRow.avatar || ""
            };

            const fix = buildFIX(msg);
            console.log("FIX:", fix);

            broadcast(JSON.stringify({ type: "message", payload: msg }));

            res.json({ status: "ok" });
          }
        );
      }
    );
  });
});

app.get("/session-check", (req, res) => {
  const userId = String(req.query.userId || "").trim();
  const sessionVersion = String(req.query.sessionVersion || "").trim();

  checkSession(userId, sessionVersion, (result) => {
    if (result.serverError) {
      return res.status(500).json({ error: "Ошибка сервера" });
    }

    if (!result.ok) {
      return sendAuthError(res);
    }

    return res.json({ status: "ok" });
  });
});

const server = app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});

const wss = new WebSocket.Server({ server });

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let data;

    try {
      data = JSON.parse(raw.toString());
    } catch (error) {
      console.error("Ошибка разбора WebSocket-сообщения:", error);
      return;
    }

    const userId = String(data.userId || "").trim();
    const text = String(data.text || "").trim();
    const room = String(data.room || "Флуд").trim();
    const sessionVersion = String(data.sessionVersion || "").trim();

    checkSession(userId, sessionVersion, (result) => {
      if (result.serverError) {
        return;
      }

      if (!result.ok) {
        ws.send(
          JSON.stringify({
            type: "force-logout",
            payload: {
              userId,
              reason: "Сессия недействительна. Войдите заново."
            }
          })
        );
        return;
      }

      if (!text) {
        return;
      }

      const time = new Date().toISOString();

      db.get(
        "SELECT username, avatar FROM users WHERE id = ?",
        [userId],
        (err, userRow) => {
          if (err) {
            console.error("Ошибка поиска пользователя в WebSocket:", err);
            return;
          }

          if (!userRow) {
            return;
          }

          db.run(
            "INSERT INTO messages (userId, text, room, time, image) VALUES (?, ?, ?, ?, ?)",
            [userId, text, room, time, ""],
            function (insertErr) {
              if (insertErr) {
                console.error("Ошибка вставки WebSocket-сообщения:", insertErr);
                return;
              }

              const msg = {
                userId,
                user: userRow.username,
                text,
                room,
                time,
                image: "",
                avatar: userRow.avatar || ""
              };

              const fix = buildFIX(msg);
              console.log("FIX:", fix);

              broadcast(JSON.stringify({ type: "message", payload: msg }));
            }
          );
        }
      );
    });
  });
});

function broadcast(payload) {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}