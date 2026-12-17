// 每日一言：内置名言库，按日期取种子每天固定一句，不依赖外网
// 仿 liberOJ 的每日一言：一句话 + 出处，每天换一句
const QUOTES = [
  "Talk is cheap. Show me the code. — Linus Torvalds",
  "Premature optimization is the root of all evil. — Donald Knuth",
  "Any sufficiently advanced technology is indistinguishable from magic. — Arthur C. Clarke",
  "The best way to predict the future is to invent it. — Alan Kay",
  "Simplicity is the ultimate sophistication. — Leonardo da Vinci",
  "It always seems impossible until it's done. — Nelson Mandela",
  "Programs must be written for people to read, and only incidentally for machines to execute. — Harold Abelson",
  "The function of good software is to make the complex appear to be simple. — Grady Booch",
  "Truth can only be found in one place: the code. — Robert C. Martin",
  "Make it work, make it right, make it fast. — Kent Beck",
  "Testing shows the presence, not the absence of bugs. — Edsger W. Dijkstra",
  "The most damaging phrase in the language is 'we've always done it this way'. — Grace Hopper",
  "You aren't going to make it by running away from your problems. — Jeff Atwood",
  "Success is not final, failure is not fatal. — Winston Churchill",
  "First, solve the problem. Then, write the code. — John Johnson",
  "The computer is a moron. — Peter Drucker",
  "Design is how it works. — Steve Jobs",
  "A computer is a tool for thinking. — Tom Duff",
  "We are what we repeatedly do. Excellence, then, is not an act, but a habit. — Aristotle",
  "The best way to predict the future is to invent it. — Alan Kay",
  "Sometimes people change, and you don't. — 佚名",
  "Stay hungry, stay foolish. — Steve Jobs",
  "The only way to do great work is to love what you do. — Steve Jobs",
  "I have not failed. I've just found 10,000 ways that won't work. — Thomas Edison",
  "Quality is not an act, it is a habit. — Aristotle",
  "Discipline is choosing between what you want now and what you want most. — Abraham Lincoln",
  "It always seems impossible until it's done. — Nelson Mandela",
  "Whether you think you can or you think you can't, you're right. — Henry Ford",
  "The greatest glory in living lies not in never falling, but in rising every time we fall. — Nelson Mandela",
  "Do not go where the path may lead, go instead where there is no path and leave a trail. — Ralph Waldo Emerson",
  "Learning never exhausts the mind. — Leonardo da Vinci",
  "If you cannot explain it simply, you do not understand it well enough. — Albert Einstein",
  "Everything should be made as simple as possible, but not simpler. — Albert Einstein",
  "The function of good software is to make the complex appear to be simple. — Grady Booch",
  "Perfection is achieved, not when there is nothing more to add, but when there is nothing left to take away. — Antoine de Saint-Exupéry",
  "Life is really simple, but we insist on making it complicated. — Confucius",
  "Our greatest glory is not in never falling, but in getting up every time we fall. — Confucius",
  "It does not matter how slowly you go as long as you do not stop. — Confucius",
  "The man who moves a mountain begins by carrying away small stones. — Confucius",
  "He who knows others is wise; he who knows himself is enlightened. — Laozi",
  "A journey of a thousand miles begins with a single step. — Laozi",
  "When we are lost in love, we are also lost in reality. — Laozi",
  "The unexamined life is not worth living. — Socrates",
  "Knowing yourself is the beginning of all wisdom. — Aristotle",
  "No man ever steps in the same river twice. — Heraclitus",
  "The only true wisdom is in knowing you know nothing. — Socrates",
  "The future belongs to those who believe in the beauty of their dreams. — Eleanor Roosevelt",
  "Everything you can imagine is real. — Pablo Picasso",
  "What we think, we become. — Buddha",
  "The mind is everything. What you think you become. — Buddha",
  "Do not dwell in the past, do not dream of the future, concentrate the mind on the present moment. — Buddha",
  "The best time to plant a tree was 20 years ago. The second best time is now. — Chinese proverb",
  "Actions speak louder than words. — Chinese proverb",
  "A journey is best measured in friends, not in miles. — Tim Cahill",
  "There is no such thing as a free lunch. — Milton Friedman",
  "Innovation distinguishes between a leader and a follower. — Steve Jobs",
  "A computer once thought at 600 MHz was unimaginably slow. — Gordon Moore",
  "The computer was born to solve the problem of computing. — Alan Kay",
  "Software is like sex: it's better when it's free. — Linus Torvalds",
  "Weeks of coding can save you hours of planning. — Unknown",
  "It is not that I am so smart, it's just that I stay with problems longer. — Albert Einstein",
  "The way to get started is to quit talking and begin doing. — Walt Disney",
  "Done is better than perfect. — Sheryl Sandberg",
  "Ideas are easy. Implementation is hard. — Guy Kawasaki",
  "Debugging is twice as hard as writing a program in the first place. — Brian Kernighan",
  "When debugging, the first rule is to change one thing at a time. — Brian Kernighan",
  "Beware of bugs in the code you wrote. — Rob Pike",
  "There are two hard things in computer science: cache invalidation and naming things. — Phil Karlton",
  "There are two hard things in computer science: cache invalidation, naming things, and off-by-one errors. — Unknown",
  "Adding breakpoints is not a debugging strategy. — Unknown",
  "Never trust a computer you can't throw out a window. — Steve Wozniak",
  "A computer without COBOL and FORTRAN is like a piece of chocolate cake without ketchup and mustard. — Bill Gates",
  "Sometimes people change, and you don't. — 佚名"
];

function quoteOfDay(date) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  // 用日期算一个稳定的种子：同一天永远是同一句
  const seed = y * 10000 + m * 100 + d;
  const index = Math.abs(seed) % QUOTES.length;
  return QUOTES[index];
}

function renderQuote() {
  const box = document.getElementById('sb-quote');
  if (!box) return;
  const text = quoteOfDay(new Date());
  const parts = text.split(' — ');
  const content = parts[0];
  const author = parts.length > 1 ? parts[1] : '';
  box.replaceChildren();
  const p = document.createElement('p');
  p.className = 'sb-quote-text';
  p.textContent = content;
  box.appendChild(p);
  if (author) {
    const cite = document.createElement('p');
    cite.className = 'sb-quote-author';
    cite.textContent = '—— ' + author;
    box.appendChild(cite);
  }
}

renderQuote();
