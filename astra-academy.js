/* Learning route and synthetic chart exercises. Planet and lesson IDs follow astra-data.js. */
const Academy = (() => {
 const modules = [
  ['Десять планет', [0,1,2,3,4,5,6,7,8,9]],
  ['Знаки зодиака', [14,15,16,17,18,19,20,21,22,23,24,25]],
  ['Стихии и кресты', [10]], ['Дома', [12,26]], ['Аспекты и орбисы', [11]],
  ['Управители и диспозиторы', [27]], ['Прогностика', [13]]
 ];
 const signs=['Овен','Телец','Близнецы','Рак','Лев','Дева','Весы','Скорпион','Стрелец','Козерог','Водолей','Рыбы'];
 const glyphs=['☉','☽','☿','♀','♂','♃','♄','♅','♆','♇'];
 const chart = {asc:120, longitudes:[138,312,157,175,38,86,181,286,344,227]};
 const comparison = {asc:240, longitudes:[138,44,124,111,200,273,356,28,318,192]};
 const practice = [
  ['Назови тему авторства из своего опыта. Запиши отдельно символ, положение и возможную интерпретацию.',
   'Найди Солнце. Как в модели ASTRA его функция соотносится со знаком и домом?',
   'Солнце во Льве в I доме. В учебной гипотезе самовыражение заметно в способе представляться и показывать авторскую позицию.'],
  ['Запиши два разных способа восстановить спокойствие после трудного дня.',
   'Найди Луну и сравни её тему с сюжетом партнёрства. Что нельзя выводить о другом человеке?',
   'Луна в Водолее в VII доме. Можно обсудить ощущение безопасности в отношениях через общие принципы. Это не описание характера партнёра.'],
  ['Перескажи одну мысль двумя способами. Подчеркни, что изменилось в передаче информации.',
   'Найди Меркурий. Как проверка деталей может проявиться в сфере личных ресурсов?',
   'Меркурий в Деве во II доме. Например, человек перепроверяет цифры перед выбором условий покупки.'],
  ['Запиши два критерия, по которым ты выбираешь между предложениями с одинаковой ценой.',
   'Найди Венеру. Как разделить символическую тему предпочтений и финансовый факт?',
   'Венера в Деве во II доме. Можно обсудить предпочтение практичной вещи. Реальный бюджет устанавливают по данным, а не по карте.'],
  ['Запиши один прямой отказ и один более осторожный способ защитить ту же границу.',
   'Найди Марс. Раздели действие, стиль и сферу его применения.',
   'Марс в Тельце в X доме. Усилие может трактоваться как последовательное действие в публичной роли. Конкретную должность это положение не задаёт.'],
  ['Запиши пример, когда новое знание помогло изменить общий принцип, а не отдельный факт.',
   'Найди Юпитер. Предложи гипотезу о расширении интересов в сфере групповой работы.',
   'Юпитер в Близнецах в XI доме. Можно рассмотреть обмен разными точками зрения в группе. Это не обещание признания.'],
  ['Запиши правило, которое помогает довести дело до конца. Добавь условие, при котором его стоит пересмотреть.',
   'Найди Сатурн. Как в примере совместить структуру и ежедневный обмен информацией?',
   'Сатурн в Весах в III доме. Один учебный сюжет — явный, согласованный порядок передачи сведений.'],
  ['Запиши старый распорядок и одну перестройку, которая меняет принцип работы.',
   'Найди Уран. Как описать изменение в сфере распорядка без предсказания события?',
   'Уран в Козероге в VI доме. Можно обсудить перестройку системы повседневных задач. Из положения не следует, когда и произойдёт ли это.'],
  ['Раздели страницу на две колонки: «Что я наблюдал» и «Как я это объяснил». Заполни их на одном примере.',
   'Найди Нептун. Назови гипотезу о совместных ресурсах, а затем проверяемый факт, нужный для её обсуждения.',
   'Нептун в Рыбах в VIII доме. Можно обсудить идеализацию договорённостей об общих средствах. Факт устанавливают по условиям договора.'],
  ['Запиши, чем смена инструмента отличается от изменения того, кто принимает решения.',
   'Найди Плутон. Представь изменение домашней системы обязанностей, не делая выводов о судьбе семьи.',
   'Плутон в Скорпионе в IV доме. Учебная гипотеза касается перестройки контроля в домашней сфере. Биографическое событие требуется подтвердить другими данными.']
 ];
 const checkpoints=[
  {id:0,module:0,title:'Солнце — Марс',topics:modules[0][1].slice(0,5)},
  {id:1,module:0,title:'Юпитер — Плутон',topics:modules[0][1].slice(5)},
  ...modules.slice(1).map(([title,topics],index)=>({id:index+2,module:index+1,title,topics}))
 ];
 function recommended(state){
  return modules.flatMap(([,ids])=>ids).find(id=>!state.done.includes(id));
 }
 function position(lambda,asc=chart.asc){
  return {longitude:lambda,sign:signs[Math.floor(lambda/30)],degree:lambda%30,
   house:1+((Math.floor(lambda/30)-Math.floor(asc/30)+12)%12)};
 }
 function exam(ids,questions,shuffle,limit=8){
  const pool=shuffle(questions.filter(q=>ids.includes(q.topic)));
  const selected=new Set();
  for(const id of ids){
   if(selected.size>=limit)break;
   const q=pool.find(q=>q.topic===id);
   if(q)selected.add(q);
  }
  for(const q of pool){
   if(selected.size>=limit)break;
   selected.add(q);
  }
  return shuffle([...selected]);
 }
 return {modules,glyphs,chart,comparison,practice,checkpoints,recommended,position,exam};
})();

/* Shifts follow civil dates. Spaced repetition continues to use elapsed time. */
const StudyCalendar = (() => {
 const defaults={anchor:'2026-12-10',workDays:2,restDays:2,workLoad:5,restLoad:10};
 const day=86_400_000;
 const loads=[5,10,20];
 function ordinal(date){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return NaN;
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date?parsed.getTime()/day:NaN;
 }
 function dateKey(now){
  const date=new Date(now);
  return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 }
 function valid(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isFinite(ordinal(value.anchor)))return false;
  const count=n=>Number.isInteger(n)&&n>=1&&n<=14;
  if(!count(value.workDays)||!count(value.restDays)||!loads.includes(value.workLoad)||!loads.includes(value.restLoad))return false;
  return value.override===undefined||Boolean(value.override&&Number.isFinite(ordinal(value.override.date))&&loads.includes(value.override.length));
 }
 function shift(preferences,date){
  const offset=ordinal(date)-ordinal(preferences.anchor);
  const cycle=preferences.workDays+preferences.restDays;
  const index=(offset%cycle+cycle)%cycle;
  const working=index<preferences.workDays;
  return {date,working,load:working?preferences.workLoad:preferences.restLoad};
 }
 function week(preferences,now){
  const today=ordinal(dateKey(now));
  return Array.from({length:7},(_,i)=>shift(preferences,new Date((today+i)*day).toISOString().slice(0,10)));
 }
 function load(preferences,now){
  const today=shift(preferences,dateKey(now));
  return preferences.override?.date===today.date?preferences.override.length:today.load;
 }
 return {defaults,dateKey,valid,shift,week,load};
})();
