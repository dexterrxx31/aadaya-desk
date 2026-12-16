export const stages = ['ದಾಖಲೆ ಪರಿಶೀಲನೆ', 'ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆ', 'ಅಂತಿಮ ನಿರ್ಧಾರ'];
export const outcomes = {open:'ಬಾಕಿ', returned:'ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ', approved:'ಅನುಮೋದಿಸಲಾಗಿದೆ', rejected:'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'};

export function transition(record, action, note) {
  if (typeof note !== 'string' || !note.trim() || note.length > 1500) throw new Error('1 ರಿಂದ 1500 ಅಕ್ಷರಗಳ ಟಿಪ್ಪಣಿ ನಮೂದಿಸಿ.');
  if (action === 'resume' && record.status === 'returned') return {stage: 0, status: 'open'};
  if (record.status === 'open') {
    if (action === 'return') return {stage: record.stage, status: 'returned'};
    if (action === 'next' && record.stage < 2) return {stage: record.stage + 1, status: 'open'};
    if (record.stage === 2 && ['approve', 'reject'].includes(action)) {
      return {stage: 2, status: action === 'approve' ? 'approved' : 'rejected'};
    }
  }
  throw new Error('ಈ ಹಂತದಲ್ಲಿ ಈ ಕ್ರಮ ಲಭ್ಯವಿಲ್ಲ.');
}

export function checklist(record, language) {
  if (language === 'en') return [
    'Compare the listed attachments with the application and check for missing evidence.',
    'Verify the declared annual income and its source in the field. Record the evidence and any differences.',
    'Read the field report and earlier notes. Record the reason for the action you choose.'
  ][record.stage];
  const missing = record.documents.filter(item => !item.present).map(item => item.name);
  return [
    missing.length ? 'ಲಗತ್ತುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ: ' + missing.join(', ') : 'ಪಟ್ಟಿಯಲ್ಲಿರುವ ಲಗತ್ತುಗಳನ್ನು ಅರ್ಜಿಯ ವಿವರಗಳೊಂದಿಗೆ ಹೋಲಿಸಿ.',
    'ಘೋಷಿತ ವಾರ್ಷಿಕ ಆದಾಯ ಮತ್ತು ಆದಾಯ ಮೂಲವನ್ನು ಕ್ಷೇತ್ರದಲ್ಲಿ ಪರಿಶೀಲಿಸಿ. ಸಾಕ್ಷ್ಯ ಮತ್ತು ವ್ಯತ್ಯಾಸಗಳನ್ನು ಟಿಪ್ಪಣಿಯಲ್ಲಿ ದಾಖಲಿಸಿ.',
    'ಕ್ಷೇತ್ರ ವರದಿ ಮತ್ತು ಹಿಂದಿನ ಟಿಪ್ಪಣಿಗಳನ್ನು ಓದಿ. ಆಯ್ಕೆ ಮಾಡಿದ ಕ್ರಮಕ್ಕೆ ಕಾರಣ ದಾಖಲಿಸಿ.'
  ][record.stage];
}
