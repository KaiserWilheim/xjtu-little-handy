export const EVENT_TYPES = [
  { id: 'celebration', icon: 'gift', color: '#D6409F', labelKey: 'event.typeCelebration' },
  { id: 'exam', icon: 'document-text', color: '#E5484D', labelKey: 'event.typeExam' },
  { id: 'study', icon: 'book', color: '#2F6BFF', labelKey: 'event.typeStudy' },
  { id: 'meeting', icon: 'people', color: '#7C5CFF', labelKey: 'event.typeMeeting' },
  { id: 'sport', icon: 'basketball', color: '#0E9F6E', labelKey: 'event.typeSport' },
  { id: 'reminder', icon: 'notifications', color: '#F08C00', labelKey: 'event.typeReminder' },
  { id: 'travel', icon: 'airplane', color: '#0EA5A5', labelKey: 'event.typeTravel' },
  { id: 'other', icon: 'calendar', color: '#6B7280', labelKey: 'event.typeOther' },
];

export const DEFAULT_EVENT_TYPE = 'other';

export function getEventType(id) {
  return EVENT_TYPES.find((item) => item.id === id) || EVENT_TYPES[EVENT_TYPES.length - 1];
}
