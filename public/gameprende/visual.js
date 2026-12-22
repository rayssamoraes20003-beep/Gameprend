document.querySelectorAll('main,.content,.page-title').forEach(el=>el.classList.add('page-enter'));
document.querySelectorAll('.tab[onclick],.tipo-btn[onclick]').forEach(el=>{el.setAttribute('role','button');el.tabIndex=0;el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}});});
