/* ============================================
   PDF配布サイト - フロントエンドロジック
   ============================================ */

(function () {
  'use strict';

  // --- 状態管理 ---
  let currentRole = null;
  let selectedFile = null;
  let selectedRole = 'teacher';
  let deletingId = null;

  // --- DOM要素 ---
  const views = {
    login: document.getElementById('login-view'),
    teacher: document.getElementById('teacher-view'),
    student: document.getElementById('student-view'),
  };

  const loginForm = document.getElementById('login-form');
  const loginPassword = document.getElementById('login-password');
  const loginError = document.getElementById('login-error');
  const loginBtn = document.getElementById('login-btn');
  const tabTeacher = document.getElementById('tab-teacher');
  const tabStudent = document.getElementById('tab-student');

  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const uploadProgress = document.getElementById('upload-progress');
  const uploadFilename = document.getElementById('upload-filename');
  const uploadPercent = document.getElementById('upload-percent');
  const uploadBar = document.getElementById('upload-bar');
  const uploadMeta = document.getElementById('upload-meta');
  const pdfGrade = document.getElementById('pdf-grade');
  const pdfSubject = document.getElementById('pdf-subject');
  const pdfTitle = document.getElementById('pdf-title');
  const pdfDesc = document.getElementById('pdf-desc');
  const uploadCancel = document.getElementById('upload-cancel');
  const uploadSubmit = document.getElementById('upload-submit');

  const filterGradeTeacher = document.getElementById('filter-grade-teacher');
  const filterSubjectTeacher = document.getElementById('filter-subject-teacher');
  const filterGradeStudent = document.getElementById('filter-grade-student');
  const filterSubjectStudent = document.getElementById('filter-subject-student');

  const pdfListTeacher = document.getElementById('pdf-list-teacher');
  const pdfListStudent = document.getElementById('pdf-list-student');
  const emptyTeacher = document.getElementById('empty-teacher');
  const emptyStudent = document.getElementById('empty-student');

  const editModal = document.getElementById('edit-modal');
  const editForm = document.getElementById('edit-form');
  const editId = document.getElementById('edit-id');
  const editGrade = document.getElementById('edit-grade');
  const editSubject = document.getElementById('edit-subject');
  const editTitle = document.getElementById('edit-title');
  const editDesc = document.getElementById('edit-desc');
  const modalClose = document.getElementById('modal-close');
  const modalCancel = document.getElementById('modal-cancel');

  const deleteModal = document.getElementById('delete-modal');
  const deleteTitleEl = document.getElementById('delete-title');
  const deleteCancel = document.getElementById('delete-cancel');
  const deleteConfirm = document.getElementById('delete-confirm');
  const deleteModalClose = document.getElementById('delete-modal-close');

  const logoutTeacher = document.getElementById('logout-teacher');
  const logoutStudent = document.getElementById('logout-student');

  const toastContainer = document.getElementById('toast-container');

  // --- ユーティリティ ---

  function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function formatDate(dateStr) {
    const date = new Date(dateStr + 'Z');
    return date.toLocaleDateString('ja-JP', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'toast-error' : ''}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 200);
    }, 2500);
  }

  function showView(viewName) {
    Object.values(views).forEach((v) => v.classList.remove('active'));
    views[viewName].classList.add('active');
  }

  async function apiRequest(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...options.headers },
      ...options,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'エラーが発生しました');
    return data;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function escapeAttr(str) {
    return str.replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/\n/g, '\\n');
  }

  // --- 認証 ---

  async function checkAuth() {
    try {
      const data = await apiRequest('/api/me');
      if (data.role) {
        currentRole = data.role;
        showView(data.role === 'teacher' ? 'teacher' : 'student');
        loadPdfs();
      }
    } catch {
      // 未ログイン
    }
  }

  tabTeacher.addEventListener('click', () => {
    selectedRole = 'teacher';
    tabTeacher.classList.add('active');
    tabStudent.classList.remove('active');
    loginPassword.value = '';
    loginError.classList.add('hidden');
  });

  tabStudent.addEventListener('click', () => {
    selectedRole = 'student';
    tabStudent.classList.add('active');
    tabTeacher.classList.remove('active');
    loginPassword.value = '';
    loginError.classList.add('hidden');
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    loginBtn.disabled = true;

    try {
      const data = await apiRequest('/api/login', {
        method: 'POST',
        body: JSON.stringify({ password: loginPassword.value, role: selectedRole }),
      });
      currentRole = data.role;
      showView(data.role === 'teacher' ? 'teacher' : 'student');
      loadPdfs();
      showToast('ログインしました');
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('hidden');
    } finally {
      loginBtn.disabled = false;
    }
  });

  async function logout() {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
      currentRole = null;
      loginPassword.value = '';
      showView('login');
      showToast('ログアウトしました');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  logoutTeacher.addEventListener('click', logout);
  logoutStudent.addEventListener('click', logout);

  // --- フィルター ---

  filterGradeTeacher.addEventListener('change', loadPdfs);
  filterSubjectTeacher.addEventListener('change', loadPdfs);
  filterGradeStudent.addEventListener('change', loadPdfs);
  filterSubjectStudent.addEventListener('change', loadPdfs);

  function getFilters() {
    if (currentRole === 'teacher') {
      return {
        grade: filterGradeTeacher.value,
        subject: filterSubjectTeacher.value,
      };
    }
    return {
      grade: filterGradeStudent.value,
      subject: filterSubjectStudent.value,
    };
  }

  // --- PDF一覧 ---

  async function loadPdfs() {
    try {
      const filters = getFilters();
      const params = new URLSearchParams();
      if (filters.grade) params.set('grade', filters.grade);
      if (filters.subject) params.set('subject', filters.subject);

      const pdfs = await apiRequest(`/api/pdfs?${params.toString()}`);
      const container = currentRole === 'teacher' ? pdfListTeacher : pdfListStudent;
      const emptyEl = currentRole === 'teacher' ? emptyTeacher : emptyStudent;

      if (pdfs.length === 0) {
        container.innerHTML = '';
        container.classList.add('hidden');
        emptyEl.classList.remove('hidden');
      } else {
        emptyEl.classList.add('hidden');
        container.classList.remove('hidden');
        renderGroupedList(container, pdfs, currentRole === 'teacher');
      }
    } catch (err) {
      showToast('教材一覧の取得に失敗しました', 'error');
    }
  }

  function renderGroupedList(container, pdfs, isTeacher) {
    container.innerHTML = '';

    // 学年→教科でグループ化
    const gradeOrder = ['中1', '中2', '中3'];
    const grouped = {};

    pdfs.forEach((pdf) => {
      const g = pdf.grade || '中1';
      const s = pdf.subject || '数学';
      if (!grouped[g]) grouped[g] = {};
      if (!grouped[g][s]) grouped[g][s] = [];
      grouped[g][s].push(pdf);
    });

    gradeOrder.forEach((grade) => {
      if (!grouped[grade]) return;

      const gradeDiv = document.createElement('div');
      gradeDiv.className = 'grade-group';

      const count = Object.values(grouped[grade]).reduce((sum, arr) => sum + arr.length, 0);
      gradeDiv.innerHTML = `
        <div class="grade-group-header">
          <h4>${escapeHtml(grade)}</h4>
          <span class="grade-badge">${count}件</span>
        </div>
      `;

      ['数学', '英語'].forEach((subject) => {
        if (!grouped[grade][subject]) return;

        const subjectDiv = document.createElement('div');
        subjectDiv.className = 'subject-group';
        subjectDiv.innerHTML = `<div class="subject-label">${escapeHtml(subject)}</div>`;

        grouped[grade][subject].forEach((pdf) => {
          subjectDiv.appendChild(createPdfItem(pdf, isTeacher));
        });

        gradeDiv.appendChild(subjectDiv);
      });

      container.appendChild(gradeDiv);
    });
  }

  function createPdfItem(pdf, isTeacher) {
    const item = document.createElement('div');
    item.className = 'pdf-item';

    const descHtml = pdf.description
      ? `<div class="pdf-item-desc">${escapeHtml(pdf.description)}</div>`
      : '';

    const teacherBtns = isTeacher
      ? `<button class="btn btn-outline btn-sm" onclick="app.editPdf(${pdf.id}, '${escapeAttr(pdf.title)}', '${escapeAttr(pdf.description || '')}', '${escapeAttr(pdf.grade)}', '${escapeAttr(pdf.subject)}')">編集</button>
         <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="app.confirmDelete(${pdf.id}, '${escapeAttr(pdf.title)}')">削除</button>`
      : '';

    item.innerHTML = `
      <div class="pdf-item-body">
        <div class="pdf-item-title">${escapeHtml(pdf.title)}</div>
        ${descHtml}
        <div class="pdf-item-meta">${formatDate(pdf.created_at)} · ${formatFileSize(pdf.file_size)}</div>
      </div>
      <div class="pdf-item-actions">
        <a href="/api/pdfs/${pdf.id}/view" target="_blank" class="btn btn-outline btn-sm">表示</a>
        <a href="/api/pdfs/${pdf.id}/download" class="btn btn-black btn-sm">DL</a>
        ${teacherBtns}
      </div>
    `;
    return item;
  }

  // --- ファイルアップロード ---

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const files = e.dataTransfer.files;
    if (files.length > 0 && files[0].type === 'application/pdf') {
      handleFileSelect(files[0]);
    } else {
      showToast('PDFファイルのみ対応', 'error');
    }
  });

  dropZone.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) handleFileSelect(fileInput.files[0]);
  });

  function handleFileSelect(file) {
    if (file.size > 50 * 1024 * 1024) {
      showToast('50MB以下にしてください', 'error');
      return;
    }
    selectedFile = file;
    pdfTitle.value = file.name.replace(/\.pdf$/i, '');
    pdfDesc.value = '';
    uploadMeta.classList.remove('hidden');
    dropZone.classList.add('hidden');
  }

  uploadCancel.addEventListener('click', () => {
    selectedFile = null;
    fileInput.value = '';
    uploadMeta.classList.add('hidden');
    dropZone.classList.remove('hidden');
    uploadProgress.classList.add('hidden');
  });

  uploadSubmit.addEventListener('click', async () => {
    if (!selectedFile) return;

    const formData = new FormData();
    formData.append('pdf', selectedFile);
    formData.append('title', pdfTitle.value || selectedFile.name.replace(/\.pdf$/i, ''));
    formData.append('description', pdfDesc.value);
    formData.append('grade', pdfGrade.value);
    formData.append('subject', pdfSubject.value);

    uploadMeta.classList.add('hidden');
    uploadProgress.classList.remove('hidden');
    uploadFilename.textContent = selectedFile.name;

    try {
      const xhr = new XMLHttpRequest();

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const pct = Math.round((e.loaded / e.total) * 100);
          uploadPercent.textContent = pct + '%';
          uploadBar.style.width = pct + '%';
        }
      });

      await new Promise((resolve, reject) => {
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText));
          } else {
            try { reject(new Error(JSON.parse(xhr.responseText).error)); }
            catch { reject(new Error('アップロード失敗')); }
          }
        };
        xhr.onerror = () => reject(new Error('ネットワークエラー'));
        xhr.open('POST', '/api/pdfs');
        xhr.send(formData);
      });

      showToast('アップロードしました');
      loadPdfs();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      selectedFile = null;
      fileInput.value = '';
      uploadProgress.classList.add('hidden');
      uploadBar.style.width = '0%';
      dropZone.classList.remove('hidden');
    }
  });

  // --- 編集モーダル ---

  window.app = window.app || {};

  window.app.editPdf = function (id, title, description, grade, subject) {
    editId.value = id;
    editTitle.value = title;
    editDesc.value = description.replace(/\\n/g, '\n');
    editGrade.value = grade;
    editSubject.value = subject;
    editModal.classList.remove('hidden');
  };

  function closeEditModal() {
    editModal.classList.add('hidden');
  }

  modalClose.addEventListener('click', closeEditModal);
  modalCancel.addEventListener('click', closeEditModal);
  editModal.addEventListener('click', (e) => {
    if (e.target === editModal) closeEditModal();
  });

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/pdfs/${editId.value}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editTitle.value,
          description: editDesc.value,
          grade: editGrade.value,
          subject: editSubject.value,
        }),
      });
      showToast('更新しました');
      closeEditModal();
      loadPdfs();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // --- 削除モーダル ---

  window.app.confirmDelete = function (id, title) {
    deletingId = id;
    deleteTitleEl.textContent = title;
    deleteModal.classList.remove('hidden');
  };

  function closeDeleteModal() {
    deleteModal.classList.add('hidden');
    deletingId = null;
  }

  deleteModalClose.addEventListener('click', closeDeleteModal);
  deleteCancel.addEventListener('click', closeDeleteModal);
  deleteModal.addEventListener('click', (e) => {
    if (e.target === deleteModal) closeDeleteModal();
  });

  deleteConfirm.addEventListener('click', async () => {
    if (!deletingId) return;
    try {
      await apiRequest(`/api/pdfs/${deletingId}`, { method: 'DELETE' });
      showToast('削除しました');
      closeDeleteModal();
      loadPdfs();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // --- 初期化 ---
  checkAuth();
})();
