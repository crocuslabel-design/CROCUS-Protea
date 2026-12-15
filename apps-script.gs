// Google Apps Script: приймає анкети артистів і демо з сайту та надсилає їх на пошту як .txt файл.
// Запускається від імені вашого Google-акаунта (crocuslabel@gmail.com).

const TO = 'crocuslabel@gmail.com';   // куди приходять листи
const DAILY_LIMIT = 40;               // максимум листів на добу (захист від спаму)

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.botcheck) return out({ ok: true });

    const isDemo = d.type === 'demo';
    const text   = String(d.text  || '').slice(0, 30000);
    const name   = String(d.name  || '').replace(/[\r\n]+/g, ' ').slice(0, 100);
    const email  = String(d.email || '').trim().slice(0, 200);
    const label  = String(d.label || '').replace(/[^\w\- ]/g, '').slice(0, 20);
    if (!text || !name || !/^\S+@\S+\.\S+$/.test(email)) return out({ ok: false, error: 'invalid' });

    // загальний ліміт на добу
    const props = PropertiesService.getScriptProperties();
    const key = 'n_' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd');
    const n = Number(props.getProperty(key) || 0);
    if (n >= DAILY_LIMIT) return out({ ok: false, error: 'limit' });
    props.setProperty(key, String(n + 1));

    // не частіше одного разу на хвилину з однієї адреси
    const cache = CacheService.getScriptCache();
    if (cache.get('e_' + email.toLowerCase())) return out({ ok: false, error: 'wait' });
    cache.put('e_' + email.toLowerCase(), '1', 60);

    const safe = name.replace(/[^\w\-]+/g, '_').slice(0, 40) || 'artist';
    const fileName = (isDemo ? 'Demo_' : 'Artist-Release-profile_') + safe + '.txt';
    const file = Utilities.newBlob(text, 'text/plain', fileName);

    // 1) лист лейблу з файлом
    MailApp.sendEmail({
      to: TO,
      replyTo: email,
      subject: isDemo
        ? 'Demo: ' + name + (label ? ' (' + label + ')' : '')
        : 'Artist profile: ' + name,
      body: text,
      attachments: [file]
    });

    // 2) підтвердження артисту (текст фіксований, без вмісту листа)
    MailApp.sendEmail({
      to: email,
      subject: isDemo ? 'We received your demo' : 'We received your profile',
      body: 'Hi!\n\nThanks, we have received your ' + (isDemo ? 'demo' : 'artist and release profile') + '. ' +
            'We will get back to you if we are interested or need anything else.\n\nCROCUS / Protea'
    });

    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: 'error' });
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
