const express = require('express');
const multer = require('multer');
const session = require('express-session');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// --- ディレクトリ準備 ---
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// --- データベース初期化 ---
const db = new Database(path.join(__dirname, 'data.db'));
db.pragma('journal_mode = WAL');

// 旧テーブルを削除して新しいスキーマで再作成
db.exec(`
  CREATE TABLE IF NOT EXISTS pdfs_v2 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    grade TEXT NOT NULL DEFAULT '中1',
    subject TEXT NOT NULL DEFAULT '数学',
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_size INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// --- 認証情報（環境変数 or デフォルト値） ---
const TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || 'sensei2026';
const STUDENT_PASSWORD = process.env.STUDENT_PASSWORD || 'seito2026';

// --- ミドルウェア ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'pdf-tutor-secret-key-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000, // 24時間
    httpOnly: true,
  }
}));

// --- Multer 設定 ---
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, uniqueSuffix + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB上限
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('PDFファイルのみアップロード可能です'), false);
    }
  }
});

// --- 認証ミドルウェア ---
function requireAuth(req, res, next) {
  if (req.session && req.session.role) {
    return next();
  }
  return res.status(401).json({ error: 'ログインが必要です' });
}

function requireTeacher(req, res, next) {
  if (req.session && req.session.role === 'teacher') {
    return next();
  }
  return res.status(403).json({ error: '教師権限が必要です' });
}

// --- 認証API ---
app.post('/api/login', (req, res) => {
  const { password, role } = req.body;

  if (role === 'teacher' && password === TEACHER_PASSWORD) {
    req.session.role = 'teacher';
    return res.json({ success: true, role: 'teacher' });
  }

  if (role === 'student' && password === STUDENT_PASSWORD) {
    req.session.role = 'student';
    return res.json({ success: true, role: 'student' });
  }

  return res.status(401).json({ error: 'パスワードが正しくありません' });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/me', (req, res) => {
  if (req.session && req.session.role) {
    return res.json({ role: req.session.role });
  }
  return res.json({ role: null });
});

// --- PDF API ---

// PDF一覧取得（認証済みユーザー）
app.get('/api/pdfs', requireAuth, (req, res) => {
  const { grade, subject } = req.query;
  let query = 'SELECT id, title, description, grade, subject, original_name, file_size, created_at FROM pdfs_v2';
  const conditions = [];
  const params = [];

  if (grade) {
    conditions.push('grade = ?');
    params.push(grade);
  }
  if (subject) {
    conditions.push('subject = ?');
    params.push(subject);
  }

  if (conditions.length > 0) {
    query += ' WHERE ' + conditions.join(' AND ');
  }
  query += ' ORDER BY grade ASC, subject ASC, created_at DESC';

  const pdfs = db.prepare(query).all(...params);
  res.json(pdfs);
});

// PDFアップロード（教師のみ）
app.post('/api/pdfs', requireTeacher, upload.single('pdf'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'ファイルが選択されていません' });
  }

  const title = req.body.title || req.file.originalname.replace(/\.pdf$/i, '');
  const description = req.body.description || '';
  const grade = req.body.grade || '中1';
  const subject = req.body.subject || '数学';

  const stmt = db.prepare(
    'INSERT INTO pdfs_v2 (title, description, grade, subject, filename, original_name, file_size) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const result = stmt.run(title, description, grade, subject, req.file.filename, req.file.originalname, req.file.size);

  res.json({
    success: true,
    pdf: {
      id: result.lastInsertRowid,
      title,
      description,
      grade,
      subject,
      original_name: req.file.originalname,
      file_size: req.file.size,
    }
  });
});

// PDF情報更新（教師のみ）
app.put('/api/pdfs/:id', requireTeacher, (req, res) => {
  const { title, description, grade, subject } = req.body;
  const pdf = db.prepare('SELECT * FROM pdfs_v2 WHERE id = ?').get(req.params.id);

  if (!pdf) {
    return res.status(404).json({ error: 'PDFが見つかりません' });
  }

  db.prepare('UPDATE pdfs_v2 SET title = ?, description = ?, grade = ?, subject = ? WHERE id = ?')
    .run(
      title || pdf.title,
      description !== undefined ? description : pdf.description,
      grade || pdf.grade,
      subject || pdf.subject,
      req.params.id
    );

  res.json({ success: true });
});

// PDF削除（教師のみ）
app.delete('/api/pdfs/:id', requireTeacher, (req, res) => {
  const pdf = db.prepare('SELECT * FROM pdfs_v2 WHERE id = ?').get(req.params.id);

  if (!pdf) {
    return res.status(404).json({ error: 'PDFが見つかりません' });
  }

  // ファイル削除
  const filePath = path.join(uploadsDir, pdf.filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  db.prepare('DELETE FROM pdfs_v2 WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// PDFダウンロード（認証済みユーザー）
app.get('/api/pdfs/:id/download', requireAuth, (req, res) => {
  const pdf = db.prepare('SELECT * FROM pdfs_v2 WHERE id = ?').get(req.params.id);

  if (!pdf) {
    return res.status(404).json({ error: 'PDFが見つかりません' });
  }

  const filePath = path.join(uploadsDir, pdf.filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'ファイルが見つかりません' });
  }

  res.download(filePath, pdf.original_name);
});

// PDFプレビュー（認証済みユーザー）
app.get('/api/pdfs/:id/view', requireAuth, (req, res) => {
  const pdf = db.prepare('SELECT * FROM pdfs_v2 WHERE id = ?').get(req.params.id);

  if (!pdf) {
    return res.status(404).json({ error: 'PDFが見つかりません' });
  }

  const filePath = path.join(uploadsDir, pdf.filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'ファイルが見つかりません' });
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(pdf.original_name)}"`);
  fs.createReadStream(filePath).pipe(res);
});

// --- Multer エラーハンドリング ---
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'ファイルサイズは50MB以下にしてください' });
    }
    return res.status(400).json({ error: `アップロードエラー: ${err.message}` });
  }
  if (err) {
    return res.status(400).json({ error: err.message });
  }
  next();
});

// --- サーバー起動 ---
app.listen(PORT, () => {
  console.log(`\n🎓 PDF配布サイトが起動しました`);
  console.log(`   URL: http://localhost:${PORT}`);
  console.log(`\n   教師パスワード: ${TEACHER_PASSWORD}`);
  console.log(`   生徒パスワード: ${STUDENT_PASSWORD}\n`);
});
