"""Prepare the unofficial consolidated Stamp Act, 1899 for Balochistan (data/acts/stamp-act-1899-balochistan.json).
Base: the federal edition in this library (Pakistan Code text). Applied to it: the Balochistan amending instruments in this library, using
the words of their official PDFs (read from their text layers, never retyped), each change with a footnote naming its source; Schedule I is
the First Schedule substituted by the Balochistan Finance Act 2019, s.2 (rows read by position: tools/schedule_rows.py).
Run after rows are made:  python3 tools/schedule_rows.py sources/pdf/balochistan-finance-act-2019.pdf 11 36 366 --json /tmp/bal_rows.json
then:  python3 tools/build_balochistan_stamp.py /tmp/bal_rows.json"""
import json, re, sys, copy, fitz
rows = json.load(open(sys.argv[1]))
fed = json.load(open('data/acts/stamp-act-1899-federal.json'))
def T(i):
    return re.sub(r'\s+', ' ', ' '.join(p.get_text() for p in fitz.open(f'sources/pdf/{i}.pdf')))
a = copy.deepcopy(fed)
S = {s['no']: s for p in a['parts'] for s in p['sections']}
fns = {}   # section no -> list of notes
def note(sec, key, text):
    S[sec].setdefault('fn', []).append({'n': key, 'text': text})
def rep(sec, old, new, key, text, rx=False):
    s = S[sec]
    for k, t in enumerate(s['text']):
        m = re.search(old, t) if rx else (t.find(old) >= 0 and re.search(re.escape(old), t))
        if m:
            s['text'][k] = t[:m.start()] + new + '{fn:%s}' % key + t[m.end():]
            note(sec, key, text); return
    raise SystemExit(f'no match in s.{sec}: {old[:60]}')
O59 = 'Stamp (Balochistan Amendment) Ordinance, 1959 (West Pakistan Ordinance XLVI of 1959)'
A64 = 'Stamp (West Pakistan Amendment) Act, 1964 (West Pakistan Act II of 1964)'
# 1959
t59 = T('stamp-balochistan-amendment-ordinance-1959')
sub1 = re.search(r'"\(2\) It extends to the whole of the Province of 2\[Balochistan\], except 4\[the Karachi Area and the Tribal Areas\]"', t59)
assert sub1
rep('1', '[(2) It extends to the whole of Pakistan.]', '[(2) It extends to the whole of the Province of Balochistan, except the Karachi Area and the Tribal Areas.]', 'b1', f'Sub-section (2) substituted by the {O59}, s.2. The Ordinance\'s own note says the words "the Karachi Area and the Tribal Areas" were substituted for "the Federal Capital and the Special Areas" by the West Pakistan adaptation order of 1964. Compare the Stamp (West Pakistan Amendment) Act, 1964, s.1(2) (that Act extends to Balochistan except the Tribal Areas).')
rep('2', 'includes a Deputy Commissioner', 'includes a [Executive District Officer (Revenue)]', 'b2', 'In clause (9), sub-clause (b), the words "Deputy Commissioner" are replaced by "Executive District Officer (Revenue)" by the Stamp (Balochistan 2nd Amendment) Ordinance, 2002 (Balochistan Ordinance VIII of 2002), s.2. The Ordinance is printed with the 2002 wording; the word "a" before it is as in the base text.')
rep('2', 'and ”signature” :', 'and ”signature” :', 'b3', f'Clause (12-A) (Collecting Government), which followed clause (12), is omitted by the {O59}, s.4.')
rep('8', 'to the Government a sum equal', 'to the [Provincial Government] a sum equal', 'b4', f'In sub-section (3) the word "Government" is replaced by "Provincial Government" by the {O59}, s.6.')
# 1964
t64 = T('stamp-west-pakistan-amendment-act-1964')
m = re.search(r'"\(1\) Where in the case of any sale.*?that Schedule\."', t64); assert m; new4 = m.group(0).strip('"')
S['4']['text'][0] = new4 + '{fn:b5}'; note('4', 'b5', f'Sub-section (1) substituted by the {A64}, s.2.')
m = re.search(r'"Provided that nothing contained in this Act shall render.*?been paid\."', t64.replace('_______ 1 The Schedule', '')) 
t64b = re.sub(r' 1 This Act was passed.*?Government of Balochistan, S&GAD’s Notification No\. SORI \(4\) 6/ S&GAD-89, dated 18th June, 1989\.', '', t64)
m = re.search(r'"Provided that nothing contained in this Act shall render chargeable with duty exceeding four rupees a counterpart.*?been paid\."', t64b); assert m
S['6']['text'][1] = m.group(0).strip('"') + '{fn:b6}'; note('6', 'b6', f'Proviso substituted by the {A64}, s.3.')
m = re.search(r'"47\. When any bill of exchange, chargeable.*?such bill or note\."|"47\. When any bill.*?bill or note\."', t64b); 
if not m: m = re.search(r'"47\. When any bill.*?relation to such bill or note\."', t64b)
assert m; s47 = m.group(0).strip('"'); s47 = re.sub(r'^47\.\s*', '', s47).replace('un- stamped', 'un-stamped')
parts = re.split(r'\s(?=Provided that)', s47)
S['47']['text'] = [parts[0] + '{fn:b7}'] + parts[1:]; note('47', 'b7', f'Section substituted by the {A64}, s.9.')
PAISA = '[not exceeding twenty-five paisa]'
rep('11', r'the duty of one anna \[or half an anna\]', '[a duty not exceeding twenty-five paisa]', 'b8', f'In clause (a) the words "the duty of one anna or half an anna" are replaced by "a duty not exceeding twenty-five paisa" by the {A64}, s.4.', rx=True)
rep('31', 'not less than eight annas', 'not less than [fifty paisa]', 'b9', f'In sub-section (1) the words "eight annas" are replaced by "fifty paisa" by the {A64}, s.5.')
rep('32', r'the duty of one anna \[or half an anna\]', '[a duty not exceeding twenty-five paisa]', 'b10', f'In the proviso the words "the duty of one anna or half an anna" are replaced by "a duty not exceeding twenty-five paisa" by the {A64}, s.6.', rx=True)
rep('34', r'a duty of one anna', 'a duty [not exceeding twenty-five paisa]', 'b11', f'The words "of one anna" are replaced by "not exceeding twenty-five paisa" by the {A64}, s.7.', rx=True)
for no, key, ref in (('35', 'b12', 'proviso (a) to section 35'), ('40', 'b13', 'sub-section (1) of section 40'), ('41', 'b14', 'section 41')):
    rep(no, r'a duty of one anna \[or half an anna ?\]', 'a duty [not exceeding twenty-five paisa]', key, f'In {ref} the words "of one anna or half an anna" are replaced by "not exceeding twenty-five paisa" by the {A64}, s.8.', rx=True)
rep('53', 'deducting one anna for each rupee or fraction of a rupee', 'deducting [ten per centum of that value]', 'b15', f'In clause (c) the words "deducting one anna for each rupee or fraction portion of a rupee" are replaced by "deducting ten per centum of that value" by the {A64}, s.10.')
rep('54', 'deducting one anna for each rupee or portion of a rupee', 'deducting [ten per centum of that value]', 'b16', f'The words "deducting one anna for each rupee or fraction portion of a rupee" are replaced by "deducting ten per centum of that value" by the {A64}, s.10.')
rep('69', r'a one-anna \[or half an anna\] adhesive stamp', 'a [five paisa, fifteen paisa or twenty-five paisa revenue adhesive] stamp', 'b17', f'In clause (b) the words "one anna or half an anna adhesive" are replaced by "five paisa, fifteen paisa or twenty-five paisa revenue adhesive" by the {A64}, s.11.', rx=True)
rep('74', r'one anna \[or half an anna\] adhesive stamps', '[five paisa, fifteen paisa or twenty-five paisa revenue adhesive] stamps', 'b18', f'In the proviso the words "one anna or half an anna adhesive" are replaced by "five paisa, fifteen paisa or twenty-five paisa revenue adhesive" by the {A64}, s.11.', rx=True)
rep('78', 'four annas per copy', '[twenty-five paisa] per copy', 'b19', f'The words "four annas" are replaced by "twenty-five paisa" by the {A64}, s.12.')
S['76A']['text'][0] = '[The Provincial Government, may by notification in the official Gazette] delegate—{fn:b20}'; note('76A', 'b20', f'The words "Central Government, subject to the provisions of section 24(1) of the Government of India Act, 1935, and the" are omitted by the {O59}, s.7. The base text\'s "Federal Government" wording is not part of the Balochistan text.')
# 1985: new 9A
t85 = T('stamp-balochistan-amendment-ordinance-1985')
m = re.search(r'“9-A\. Power of Provincial Government to exempt certain instruments\. ― (The Provincial Government may.*?banking business\.)', t85); assert m
exp = re.search(r'Explanation\. ― (For the purpose of this section, “banking company” shall have the same meanings as have been assigned to it in the Banking Tribunals Ordinance, 1984)1', t85); assert exp
n9a = {'no': '9A', 'title': 'Power of Provincial Government to exempt certain instruments', 'page': S['9'].get('page'), 'text': [m.group(1) + '{fn:b21}', 'Explanation.— ' + exp.group(1) + '.'], 'fn': [{'n': 'b21', 'text': 'Inserted by the Stamp (Balochistan Amendment) Ordinance, 1985 (Balochistan Ordinance I of 1985), s.2, after section 9.'}]}
# 2001: 27A replaced
t01 = T('stamps-balochistan-amendment-ordinance-2001')
t01 = re.sub(r' 1 This Ordinance was made by the Governor.*?dated 9th May, 1975\.', '', t01)
m = re.search(r'"27-A\. Valuation of Urban land\. (\(1\).*?mutatis mutandis)"', t01); assert m
body = m.group(1); subs = re.split(r'\s(?=\([234]\) )', body)
n27a = {'no': '27A', 'title': 'Valuation of Urban land', 'page': S['27A'].get('page'), 'text': [subs[0] + '{fn:b22}'] + subs[1:], 'fn': [{'n': 'b22', 'text': 'Inserted by the Stamps (Balochistan Amendment) Ordinance, 2001 (Balochistan Ordinance IV of 2001), s.2, after section 27, as printed there (including its typing: "sub section (I)", "section 3I"). The federal edition\'s section 27A, a different provision made for the Islamabad Capital Territory, is not used here.'}]}
for p in a['parts']:
    out = []
    for s in p['sections']:
        if s['no'] == '27A': out.append(n27a)
        else: out.append(s)
        if s['no'] == '9': out.append(n9a)
    p['sections'] = out
# federal-only (Islamabad Capital Territory) provisions kept from the base: flag them
note('2', 'b23', 'Clauses (11), (11A), (13) and the end of clause (14) (e-stamp, instruments in electronic form) are in the federal edition from the Finance Act 2021 (Act VIII of 2021), made for the Islamabad Capital Territory. No Balochistan instrument in this library makes them; whether they apply in Balochistan is not shown here (the Balochistan e-Stamp Rules, 2021 are in this library).')
S['2']['text'][0] += '{fn:b23}'
note('10', 'b24', 'The words "or e-stamps" are in the federal edition from the Finance Act 2021 (federal, Islamabad Capital Territory); no Balochistan instrument in this library makes them.')
S['10']['text'][0] += '{fn:b24}'
note('32', 'b25', 'Section 32A (certificate of designated officer, e-stamp) is in the federal edition from the Finance Act 2021 (federal, Islamabad Capital Territory); no Balochistan instrument in this library makes it. It is left in the text of section 32 as in the base.')
S['32']['text'][-1] += '{fn:b25}'
# Schedule I from the Balochistan Finance Act 2019
def cell(t): return re.sub(r'\s+', ' ', (t or '').replace('|', '/')).strip()
out = ['STAMP DUTY ON INSTRUMENTS', '[See section 3]', 'The First Schedule as substituted by the Balochistan Finance Act, 2019 (Balochistan Act V of 2019), s.2, in force from 1 July 2019. Rows pair each duty with its item by position on the official PDF\'s pages 11 to 36; check a rate against that page before relying on it. The article number 53 is not printed in the PDF for the receipts entry and is shown in brackets.', '|!Article|Description of instrument|Proper stamp duty']
fixed = []
for r in rows:
    items = r['items']
    if r['art'] == '52':
        k = next((k for k, i in enumerate(items) if i['text'].startswith('RECEIPTS as defined')), None)
        if k is not None:
            fixed.append({'art': '52', 'title': r['title'], 'items': items[:k]}); fixed.append({'art': '[53]', 'title': 'RECEIPTS', 'items': items[k:]}); continue
    fixed.append(r)
for r in fixed:
    for k, i in enumerate(r['items']):
        out.append(f"|{r['art'] if k == 0 else ''}|{cell(i['text'])}|{cell(i['duty'])}")
a['schedules'] = [{'title': 'First Schedule (Schedule I)', 'text': out, 'page': None}]
a.update({'id': 'stamp-act-1899-balochistan', 'title': 'The Stamp Act, 1899 (Balochistan edition, unofficial compilation)', 'jurisdiction': 'Balochistan',
  'aliases': ['Balochistan Stamp Act', 'Stamp Act Balochistan', 'Stamp Act 1899 Balochistan', 'stamp duty Balochistan'],
  'source': {'name': 'Unofficial compilation prepared from the Pakistan Code text of the Act and the Government of Balochistan\'s own amending instruments (Balochistan Code)', 'url': 'http://balochistancode.gob.pk/laws_rules.aspx?wise=alphabetical&opento=1'},
  'amendedUpToLabel': 'Unofficial compilation up to the Balochistan Finance Act 2019 (the amending instruments in this library; prepared 13 Dec 2026)',
  'editionNote': 'No official consolidated text exists for Balochistan. This compilation applies the Balochistan amending instruments in this library to the federal edition\'s text; each change has a footnote naming its source. It is not an official text.',
  'caution': 'UNOFFICIAL COMPILATION, prepared by Claude at the editor\'s instruction (13 Dec 2026); not an official text and not checked by a person. Method: the federal edition (Pakistan Code text) is the base; the Balochistan Ordinances of 1959, 1985, 2001 and 2002 and the 1964 Act are applied using the words of their official PDFs, each with a footnote; Schedule I is the First Schedule substituted by the Balochistan Finance Act 2019. Known limits: (1) the base is the federal text, which carries changes made for the Islamabad Capital Territory (Finance Act 2021 e-stamp provisions and some entries of the Federal Laws (Revision and Declaration) Ordinance 1981); the e-stamp ones are footnoted, the others are not identified; (2) Balochistan Finance Acts other than 2018 and 2019 are not in this library, so later changes may be missing; (3) the Schedule is read by position from a PDF. Read the amending instruments (linked in the library) for the authority.',
  'amendsRecorded': True, 'verification': {'status': 'unverified', 'note': 'Unofficial compilation prepared by Claude; not checked by a person and never to be declared verified against an official text, because none exists.'}})
a['lastAmended'] = '2019-07-25'
a.pop('numberingGaps', None); a.pop('sourcePdf', None); a.pop('pdfOnly', None)
json.dump(a, open('data/acts/stamp-act-1899-balochistan.json', 'w'), ensure_ascii=False, indent=1); open('data/acts/stamp-act-1899-balochistan.json', 'a').write('\n')
print('sections', sum(len(p['sections']) for p in a['parts']), 'schedule lines', len(out), 'notes', sum(len(s.get('fn', [])) for p in a['parts'] for s in p['sections']))
