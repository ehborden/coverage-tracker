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

  test('a schedule upload drops flags that no longer land on a senior class, and keeps the ones that do', async ({ page }) => {
    page.on('dialog', d => d.accept());
    await gotoApp(page);
    await page.evaluate((roster) => setRoster(roster), [
      teacher('t1', 'Flagged Teacher', [{ day: 'Monday', period: 1 }, { day: 'Wednesday', period: 5 }]),
    ]);
    await page.evaluate((text) => {
      const file = new File([text], 'schedule.csv', { type: 'text/csv' });
      loadScheduleCSV({ target: { files: [file], value: '' } });
    }, 'Teacher,Class ID,Description,Meeting Times,Status,Room,Co-Teacher\n'
      + 'Flagged Teacher,SPAN 12-3,Spanish 12,M-1,Active,225,\n'
      + 'Flagged Teacher,SPAN 10-4,Spanish 10,W-5,Active,225,\n');
    await page.waitForTimeout(200);
    const temp = await page.evaluate(() => getRoster().find(t => t.name === 'Flagged Teacher').tempPeriods);
    expect(temp).toEqual([{ day: 'Monday', period: 1 }]);
  });

  test('opening the Grade 12 window removes stale flags and says so', async ({ page }) => {
    await gotoApp(page);
    await page.evaluate((roster) => {
      setRoster(roster);
      scheduleData = {
        'Flagged Teacher': [{ day: 'Wednesday', period: 7, courseName: 'Spanish 12-3', section: 'SPAN 12-3', room: '225' }],
      };
      openGrade12TempModal();
    }, [teacher('t1', 'Flagged Teacher', [{ day: 'Wednesday', period: 5 }])]);
    await expect(page.locator('.g12-pruned-note')).toContainText('Removed 1 old temp period');
    expect(await page.evaluate(() => getRoster()[0].tempPeriods)).toEqual([]);
  });

  test('with no schedule loaded, flags are left alone', async ({ page }) => {
    await gotoApp(page);
    const removed = await page.evaluate((roster) => {
      setRoster(roster);
      scheduleData = {};
      return pruneStaleTempPeriods();
    }, [teacher('t1', 'Flagged Teacher', [{ day: 'Wednesday', period: 5 }])]);
    expect(removed).toBe(0);
    expect(await page.evaluate(() => getRoster()[0].tempPeriods)).toEqual([{ day: 'Wednesday', period: 5 }]);
  });
});

test('Start New Year clears every Grade 12 temp period and says so', async ({ page }) => {
  await gotoApp(page);
  const messages = [];
  page.on('dialog', d => {
    messages.push(d.message());
    if (d.type() === 'prompt') return d.accept(d.message().match(/Type (\S+) to clear/)[1]);
    return d.accept();
  });
  await page.evaluate((roster) => {
    // The two downloads are covered elsewhere; this test is about what gets cleared
    exportAllData = () => {};
    exportToExcel = () => {};
    setRoster(roster);
    setLog([{ date: '2026-05-20', absentTeacher: 'Absent Teacher', period: 5, coveringTeacher: 'Flagged Teacher' }]);
    startNewYear();
  }, [
    teacher('t1', 'Flagged Teacher', [{ day: 'Wednesday', period: 5 }, { day: 'Friday', period: 2 }]),
    teacher('t2', 'Absent Teacher', []),
  ]);
  expect(await page.evaluate(() => getRoster().map(t => t.tempPeriods))).toEqual([[], []]);
  expect(messages[0]).toContain('Grade 12 temp periods');
  expect(messages[messages.length - 1]).toContain('Cleared 2 Grade 12 temp periods.');
});
