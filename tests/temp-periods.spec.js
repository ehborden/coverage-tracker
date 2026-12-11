const { test, expect } = require('@playwright/test');
const { gotoApp } = require('./helpers');

// Grade 12 temp periods are stored as a bare day + period. After a new
// schedule, an old flag can point at a slot where the teacher has no
// senior class at all, and the engine used to treat it as available.
const WEDNESDAY = '2026-06-03';
const noAvail = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [] };
const teacher = (id, name, tempPeriods) => ({ id, name, tier: '1', highAvail: false, excluded: false,
  avail: { ...noAvail }, lastCoverageDate: '', previousCoverageDate: '', totalCoverages: 0, tempPeriods });

async function runWednesdayP5(page, flaggedClass) {
  page.on('dialog', d => d.accept());
  await gotoApp(page);
  await page.evaluate(({ date, flaggedClass, roster }) => {
    setRoster(roster);
    setLog([]);
    scheduleData = {
      'Absent Teacher': [{ day: 'Wednesday', period: 5, courseName: 'Chemistry 10-4', section: 'SCI 10-4', room: '409' }],
      // The flagged teacher's real senior class now meets period 7
      'Flagged Teacher': [{ day: 'Wednesday', period: 7, courseName: 'Spanish 12-3', section: 'SPAN 12-3', room: '225' }]
        .concat(flaggedClass ? [flaggedClass] : []),
    };
    document.getElementById('run-date').value = date;
    renderAbsencesTable();
    const row = document.querySelector('#absences-tbody tr');
    row.querySelector('.abs-teacher').value = 'Absent Teacher';
    row.querySelector('.abs-period').value = '5';
    row.querySelector('.abs-course').value = 'Chemistry 10-4';
  }, { date: WEDNESDAY, flaggedClass, roster: [
    teacher('t1', 'Flagged Teacher', [{ day: 'Wednesday', period: 5 }]),
    teacher('t2', 'Absent Teacher', []),
  ] });
  await page.evaluate(() => runCoverage());
  return page.evaluate(() => getLog()[0]);
}

test.describe('Grade 12 temp periods', () => {
  test('a stale flag on a prep period does not make the teacher available', async ({ page }) => {
    const entry = await runWednesdayP5(page, null);
    expect(entry.coveringTeacher).not.toBe('Flagged Teacher');
  });

  test('a stale flag on a slot where the teacher teaches non-seniors does not make them available', async ({ page }) => {
    const entry = await runWednesdayP5(page,
      { day: 'Wednesday', period: 5, courseName: 'Spanish 10-4', section: 'SPAN 10-4', room: '225' });
    expect(entry.coveringTeacher).not.toBe('Flagged Teacher');
  });

  test('a flag on a real grade 12 class still works, and the reason says so', async ({ page }) => {
    const entry = await runWednesdayP5(page,
      { day: 'Wednesday', period: 5, courseName: 'Spanish 12-1', section: 'SPAN 12-1', room: '225' });
    expect(entry.coveringTeacher).toBe('Flagged Teacher');
    expect(entry.assignReason).toContain('Grade 12 temp period');
  });
});
