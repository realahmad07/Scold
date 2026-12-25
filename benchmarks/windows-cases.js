'use strict';
// Deterministic, disposable Windows fixture cases. Each has independently checked state.
function windowsCases(count = 240) {
  const subjects = ['meeting notes','travel request','inventory item','project update','expense note','delivery record',
    'reading list','service request','training record','event reminder','equipment log','customer note'];
  return Array.from({length:Math.min(1000,Math.max(1,Math.floor(count)))}, (_,i) => {
    const subject = subjects[i % subjects.length], reviewed = Math.floor(i / subjects.length) % 2 === 1;
    const attachment = Math.floor(i / (subjects.length * 2)) % 2 === 1;
    return { id:'win-' + String(i+1).padStart(3,'0'), reference:'REF-' + (i+1001),
      description:subject + ' ' + (i+1), reviewed, attachment };
  });
}
module.exports = { windowsCases };
