import zh from '../locale/zh.json' with {type:'json'}
import en from '../locale/en.json' with {type:'json'}
import ja from '../locale/ja.json' with {type:'json'}
import es from '../locale/es.json' with {type:'json'}
import fr from '../locale/fr.json' with {type:'json'}
import de from '../locale/de.json' with {type:'json'}
import ru from '../locale/ru.json' with {type:'json'}
import pt from '../locale/pt.json' with {type:'json'}
const resources={zh,en,ja,es,fr,de,ru,pt}
export function words(lang){const r=resources[lang]??en;return {...r.meta,...r.ui}}
