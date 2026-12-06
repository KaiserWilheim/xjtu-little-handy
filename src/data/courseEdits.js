import { hashJson } from '../utils/hash';
import {
  applyModifications,
  getCourses,
  getRuntimeClassSchedule,
  getRuntimeModSchedule,
  setRuntimeModSchedule,
} from './schedule';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function sortedWeeks(weeks) {
  const unique = [...new Set((Array.isArray(weeks) ? weeks : []).map(Number))].filter(
    (week) => Number.isInteger(week) && week >= 1 && week <= 16,
  );
  return unique.sort((left, right) => left - right);
}

export function normalizeArrangement(session = {}) {
  const normalized = {
    day: Math.min(Math.max(Number(session.day) || 1, 1), 7),
    week: sortedWeeks(session.week),
    start: Math.min(Math.max(Number(session.start) || 1, 1), 10),
    end: Math.min(Math.max(Number(session.end) || 1, 1), 10),
    place: String(session.place || '').trim(),
  };
  if (normalized.end < normalized.start) normalized.end = normalized.start;
  if (session.note) normalized.note = String(session.note);
  return normalized;
}

function normalizedArrangements(list) {
  return (Array.isArray(list) ? list : []).map(normalizeArrangement);
}

function arrangementsEqual(left, right) {
  return JSON.stringify(normalizedArrangements(left)) === JSON.stringify(normalizedArrangements(right));
}

export function makeChangeId() {
  return `chg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function makeLocalCourseId() {
  const used = new Set(getCourses().map((course) => course.id));
  let id = '';
  do {
    id = `LOCAL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  } while (used.has(id));
  return id;
}

/** 以官方课程为基准，套用该课程已有的修改，得到当前生效版本。 */
export function buildCourseDraft(officialCourse, changes = getRuntimeModSchedule().changes || []) {
  if (!officialCourse) return null;
  const ownChanges = (changes || []).filter((change) => change.courseCode === officialCourse.id);
  const applied = applyModifications([officialCourse], ownChanges);
  return applied[0] ? clone(applied[0]) : null;
}

/** 课程级 update：把整门课的变化合成一条 patch。没有变化返回 null。 */
export function buildCourseChange(officialCourse, draft) {
  if (!officialCourse || !draft) return null;
  const patch = {};
  const name = String(draft.name || '').trim();
  const teacher = String(draft.teacher || '').trim();
  if (name !== officialCourse.name) patch.name = name;
  if (teacher !== (officialCourse.teacher || '')) patch.teacher = teacher;
  const arrangements = normalizedArrangements(draft.arrangements);
  if (!arrangementsEqual(arrangements, officialCourse.arrangements)) {
    patch.arrangements = arrangements;
  }
  if (!Object.keys(patch).length) return null;
  return {
    id: makeChangeId(),
    type: 'update',
    target: 'course',
    courseCode: officialCourse.id,
    patch,
    baseHash: hashJson(officialCourse),
    modifiedAt: new Date().toISOString(),
  };
}

export function buildAddChange(course) {
  const clean = {
    id: course.id,
    name: String(course.name || '').trim(),
    teacher: String(course.teacher || '').trim(),
    arrangements: normalizedArrangements(course.arrangements),
  };
  return {
    id: makeChangeId(),
    type: 'add',
    target: 'course',
    courseCode: clean.id,
    course: clean,
    modifiedAt: new Date().toISOString(),
  };
}

export function buildDeleteChange(officialCourse) {
  return {
    id: makeChangeId(),
    type: 'delete',
    target: 'course',
    courseCode: officialCourse.id,
    baseHash: hashJson(officialCourse),
    modifiedAt: new Date().toISOString(),
  };
}

/** 该课程的全部修改替换为 nextChanges（课程级整体替换，不叠加）。 */
export function replaceCourseChanges(courseId, nextChanges = []) {
  const current = getRuntimeModSchedule();
  const changes = (current.changes || []).filter((change) => change.courseCode !== courseId);
  const next = {
    ...current,
    version: Number(current.version) || 1,
    updatedAt: new Date().toISOString(),
    changes: [...changes, ...nextChanges],
  };
  setRuntimeModSchedule(next);
  return next;
}

export function restoreCourse(courseId) {
  return replaceCourseChanges(courseId, []);
}

/** 列表数据：官方课程 + 自定义课程 + 已删除官方课程。 */
export function getCourseRows() {
  const official = getRuntimeClassSchedule();
  const effective = getCourses();
  const effectiveById = new Map(effective.map((course) => [course.id, course]));
  const officialIds = new Set(official.map((course) => course.id));
  const changes = getRuntimeModSchedule().changes || [];
  const modifiedIds = new Set(
    changes.filter((change) => change.courseCode && change.type !== 'add').map((change) => change.courseCode),
  );

  const rows = official.map((course) => {
    const current = effectiveById.get(course.id);
    return {
      key: course.id,
      course: current || course,
      official: course,
      custom: false,
      deleted: !current,
      modified: modifiedIds.has(course.id),
    };
  });

  effective
    .filter((course) => !officialIds.has(course.id))
    .forEach((course) => {
      rows.push({
        key: course.id,
        course,
        official: null,
        custom: true,
        deleted: false,
        modified: true,
      });
    });

  return rows;
}
