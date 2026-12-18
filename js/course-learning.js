/* Presentation helpers. The only locally persisted data are account/course IDs
   and the index of a deliberately opened lesson. No protected content or URLs. */
(function (global) {
  'use strict';
  const KEY = 'adpel_course_resume_v1';
  const LIMIT = 32;
  function countLessons(value) {
    const total = Number(value);
    return Number.isSafeInteger(total) && total >= 0 ? total : 0;
  }
  function progress(total, indexes) {
    total = countLessons(total);
    const valid = new Set((Array.isArray(indexes) ? indexes : []).filter(i => Number.isInteger(i) && i >= 0 && i < total));
    return { total, done: valid.size, percent: total ? Math.round(valid.size / total * 100) : 0, completed: valid };
  }
  function catalogProgress(total, done) {
    total = countLessons(total);
    done = Math.min(total, countLessons(done));
    return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
  }
  function validRecord(row) {
    return row && typeof row.owner === 'string' && row.owner.length > 0 &&
      typeof row.course === 'string' && row.course.length > 0 && Number.isSafeInteger(row.index) && row.index >= 0;
  }
  function read(storage) {
    try {
      const rows = JSON.parse(storage.getItem(KEY) || '[]');
      return Array.isArray(rows) ? rows.filter(validRecord).slice(0, LIMIT) : [];
    } catch (_) { return []; }
  }
  function lastLesson(storage, owner, course, total) {
    const match = read(storage).find(row => row.owner === owner && row.course === course);
    return match && match.index < countLessons(total) ? match.index : null;
  }
  function recordLesson(storage, owner, course, index) {
    const entry = { owner, course, index };
    if (!validRecord(entry)) return;
    const rows = read(storage).filter(row => row.owner !== owner || row.course !== course);
    try { storage.setItem(KEY, JSON.stringify([entry, ...rows].slice(0, LIMIT))); } catch (_) { /* optional */ }
  }
  function recommendation(total, indexes, last) {
    const p = progress(total, indexes);
    if (!p.total) return null;
    const validLast = Number.isInteger(last) && last >= 0 && last < p.total;
    if (validLast && !p.completed.has(last)) return last;
    if (p.done === p.total) return validLast ? last : 0;
    for (let i = 0; i < p.total; i++) if (!p.completed.has(i)) return i;
    return 0;
  }
  const api = { countLessons, progress, catalogProgress, lastLesson, recordLesson, recommendation };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.ADPELCourseLearning = api;
})(typeof window !== 'undefined' ? window : null);
