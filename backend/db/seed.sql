-- The blog posts served at /api/blog, oldest first; add a new post at the end.
-- The first 11 come from js/blog.js on the gh-pages branch.
-- Content is plain text, and the post page keeps its line breaks.
-- Loaded after schema.sql when the Kubernetes Postgres starts.
-- Spec: docs/specs/k8s-deploy.md
INSERT INTO blog_posts (title, content) VALUES
  ('The Genesis: Why Start a Blog?',
   'The decision to start this blog was born out of a desire to document my journey in the tech space. Over the years, I''ve been a silent observer, soaking up knowledge from the incredible tech community. Now, it''s time to give back, to share my own learnings, challenges, and triumphs as I navigate the ever-evolving landscape of technology.'),
  ('A Trip Down Memory Lane: Rediscovering Web Development',
   'As I dust off the virtual pen and paper for this inaugural post, I''m reminded of the first lines of code I ever wrote. Today''s adventure took me back to the basics, to the fundamentals that sparked my passion for web development. A quick shoutout to the Stack Overflow community for being my guiding light as I revisited npm scripts to launch a local server. (Check out the thread here if you''re feeling a bit nostalgic or in need of a quick refresher!)'),
  ('Navigating Uncharted Waters',
   'Launching a blog feels like setting sail into uncharted waters. It''s a blend of excitement and anticipation, wondering where this journey will take me and who I''ll meet along the way. I''m ready to embrace the learning curve, share my discoveries, and connect with fellow enthusiasts who stumble upon these digital pages.'),
  ('What to Expect: A Chronicle of Tech Adventures',
   'In the coming posts, you can expect a mix of personal anecdotes, tech tutorials, and reflections on industry trends. Consider this blog a shared space where we can explore, learn, and grow together. From coding triumphs to the occasional debugging misadventure, I invite you to join me on this rollercoaster of tech exploration.'),
  ('Closing Thoughts: Here''s to New Beginnings',
   'As I pen down these thoughts, I''m filled with a sense of anticipation and optimism. This is not just my first blog post—it''s a declaration of a new chapter, a commitment to sharing, learning, and building connections in the vast landscape of the blogosphere. Here''s to many more posts, discoveries, and shared moments on this exciting journey. Thank you for joining me, and I look forward to the adventures that lie ahead!'),
  ('Finished with Identifying Irises!',
   'Embarking on the journey of machine learning often begins with the classic ''Identify Irises'' project. Thanks to the wonders of scikit-learn, my initial foray into this fascinating realm proved to be quite seamless. The task of sorting irises into distinct classes—Setosa, Versicolour, and Virginica—became a walk in the park with the powerful capabilities of scikit-learn. This project, often touted as a common first step in the world of machine learning, serves as an excellent introduction to the practical application of algorithms and model training. But as the saying goes, ''Once you master the basics, it''s time to level up.'''),
  ('The Transition to Sales Forecasting',
   'The ease of identifying irises sparked my curiosity about more complex real-world applications of machine learning. Enter the realm of sales forecasting—a critical business practice that leverages historical data to estimate future sales. This shift from the botanical world to the retail landscape marks a natural progression in my machine learning journey. In the context of sales forecasting, the questions become more intricate. How can we predict future sales based on historical data? How do external factors like seasonal markdowns impact sales figures? Enter my latest endeavor: a machine learning project centered around predicting department-wide sales for 45 Walmart stores across diverse regions.'),
  ('Navigating the Sales Forecasting Landscape',
   'This project presents a unique challenge, dealing with a real-world sales dataset provided by Walmart. The objective is clear: predict department-wide sales while factoring in significant seasonal markdown periods—think Labor Day, Thanksgiving, and Christmas. The intricacies of this task require a more nuanced approach, pushing me to explore advanced machine learning techniques to ensure accurate and insightful predictions.'),
  ('Why Sales Forecasting Matters',
   'The relevance of sales forecasting cannot be overstated. Businesses rely on these predictions to make informed decisions, optimize inventory management, and adapt to changing market dynamics. As technology evolves, so do the tools at our disposal, with machine learning emerging as a powerful ally in enhancing the accuracy and efficiency of sales forecasts. So, buckle up for this new adventure! From identifying irises to navigating the intricate landscape of sales forecasting, each project contributes to my growth as a data enthusiast. I''m excited to delve into the complexities of this sales forecasting challenge, armed with the knowledge gained from simpler projects and the powerful capabilities of machine learning tools. Stay tuned for updates on the progress of this project, and as always, feel free to share your insights or embark on this learning journey with me.'),
  ('Excited to Attend Utah Tech Week Next Week!',
   'As the tech industry continues to evolve and shape our world, there''s an exciting buzz in the air as Utah Tech Week approaches. From groundbreaking innovations to collaborative networking opportunities, this event promises to be a hub for tech enthusiasts, professionals, and curious minds alike. As someone who is passionate about technology, I can''t wait to attend Utah Tech Week and immerse myself in the dynamic and ever-evolving tech landscape.'),
  ('Time to renew my CompTIA certs again',
   'This time I''m diving into Linux Plus! I''ve been working with Linux for a few years now, but I have to say, I wish I had taken this certification sooner. It''s been an eye-opener to learn some of the neat tips and tricks that I hadn''t come across before. I''m excited to see where this certification will take me in my career.'),
  ('Anime Notify: starting with the boring part',
   'Anime Notify is my newest project, and today it''s mostly an idea with good plumbing. The idea: pick the shows you follow, and your phone tells you when the subtitled episode is due on streaming.

There is no app yet. What exists as of late December 2026 is a public repository started from AI Bootstrap, my template for building software with AI agents. That gives it automated checks, a review process and rules for the agents from the first commit.

Copying a template has its own trap. The copy still described itself as the template. Its setup commands pointed at the wrong repository, and its checklist showed steps as done that had only been done somewhere else. Anyone who trusted it, person or agent, would have been misled. So the first approved spec isn''t a feature. It turns the copy into a project that tells the truth about itself.

The big questions are still open: which app framework to use, what the server looks like, and where reliable episode times come from. Each one gets its own spec before any code.'),
  ('Chin Up: a party game that fits in a browser tab',
   'Chin Up is a guessing game for a group of friends and one phone. You hold the phone to your forehead, everyone else shouts clues, and you guess the word. Tilt down if you got it, tilt up to pass. You''ll also be able to write your own decks and share them with a link.

It isn''t playable yet. I''m aiming to have the first version ready for January 1, 2027.

The design goal is to keep it small. It will be a static web app: nothing to install, no accounts, no database, and no server of mine to look after. If a deck can travel inside a link, there is no need to store it anywhere.

The risky part is the tilt. The whole game depends on a browser reading a phone''s movement well enough to tell "correct" from "pass" while someone is laughing and waving it around. So the first thing to build is a tilt test on real phones, before any decks, timers or scores. If that doesn''t work, it''s better to find out before the rest exists.'),
  ('Travel Map: uncovering the places you''ve been',
   'Travel Map starts with a dark map. A glowing path moves across it, and the ground around the path clears as it goes, so you watch the places you''ve been appear. The plan is to feed it your own Google Timeline export and replay your travels in about a minute.

Right now it''s a prototype that covers one state, Utah, with a made-up journey. It has the state''s water, parks, main roads and towns, and landmarks light up as the path gets close. It can''t read a real export yet. First I want to know whether the replay feels like exploring.

A few details took more thought than I expected:

Time. A real journey has long quiet stretches. If you spend ten days in one place, nobody wants to watch ten days of nothing, so long stays shrink to a second or less of the replay.

Flights. A big jump between two points is drawn as a faint arc and clears nothing underneath. Flying over a place isn''t visiting it.

Privacy. Location history is about as personal as data gets. The rule for this project is that it never leaves your device: no upload and no account. Even the test data is invented, so nobody''s real movements end up in the repository.

Next up are the controls: play, pause and a slider to drag through time.'),
  ('Job Alerts: watching career pages so I don''t have to',
   'Job Alerts does one thing. You give it a company''s career page and some keywords, and it emails you when a new job matches.

Under that sentence is a TypeScript app in three parts. A Next.js dashboard manages your watches. An API sits behind it. A separate worker checks the pages on a schedule, so one slow career page can''t hold up the website. PostgreSQL stores the jobs and Redis holds the queue. It runs on the same home Kubernetes cluster as this site.

The email is the easy part. These were harder:

The first check has to stay quiet. A new watch might find 40 open jobs, and none of them are news. The first check saves them as a baseline, and only jobs that appear later can trigger an alert.

Most career pages are hard to read. I started with the structured job data that pages can publish for search engines, and found that few real pages do. Many companies do host their jobs on Greenhouse, Lever or Ashby, though, and all three publish the same list as a public feed. Reading the feed is cleaner than scraping and easier on their servers.

Failure has to be visible. If a page can''t be read, "no new jobs" is a lie. The dashboard says when a watch is retrying, not working, or on a site that isn''t supported yet.

It also tries to be a polite visitor. It follows robots.txt, says who it is, and spaces out its requests. Where a site''s terms rule out automated monitoring, it doesn''t get special support.

Next is the case where a company embeds one of those job lists in its own careers page.'),
  ('AI Bootstrap: guardrails for coding with AI agents',
   'AI agents write most of the code in my recent projects. AI Bootstrap is how I keep that under control. It''s a public template repository with no product in it, only the setup around the work: specs, tests, checks, agent roles and rules.

The core rule is that nothing gets built without a spec I''ve approved. A spec lists what must be true when the work is done, and each item has to be proven by a test or by a check someone really ran. Then the work passes between agents with separate jobs: one plans, one writes failing tests, one makes them pass, one cleans up, and one reviews the result without having seen the reasoning behind it. The one writing the code isn''t allowed to edit the tests.

Around that are guards that block risky actions, such as reading secret files or pushing straight to the main branch.

The part I find most useful is the weekly retro. Each mistake gets traced to a cause, and the fix goes into a rule, a test or a script, so the next session starts with it. Two lessons so far:

A guard needs a test for what it should let through. Without one, a guard that refuses everything passes all its tests.

Running agents in parallel moves the bottleneck. With several pull requests open at once, I clicked "Update branch" 28 times in two weeks. The fix was a merge queue, plus a check that warns when two open changes will collide.

Travel Map, Chin Up and Anime Notify all started from this template, and this site and Job Alerts take improvements from it too. When one project learns something, the others can pick it up.'),
  ('Moving this site to a cluster in my house',
   'Until this month, this site lived on GitHub Pages. That''s a great home for static files, but it can''t run a backend, and I wanted one. The page you''re reading now comes from a Kubernetes cluster I run at home.

The site is a React front end, a small Express API and a PostgreSQL database, each in its own container. When a change is merged, GitHub Actions builds the images, starts them together to check that the pages and the blog respond, and then deploys that exact version. Visitors come in through a Cloudflare Tunnel, which connects outward from the cluster, so I didn''t have to open any ports on my router.

Because it''s my house on the other end, I spent time on limits. The containers don''t run as root and can''t write to their own file systems. Each one can only talk to the services it needs. The account that deploys the site can change this site and nothing else on the cluster.

My favorite fix came from a mistake. The deploy logged in to my private network with a saved password, and the wrong value got saved, twice. GitHub never shows a saved secret again, so the only symptom was a failed deploy. Now there is no saved password for that step. GitHub signs a short-lived token for each deploy, and the network checks the signature.

The site got a new look too. The first redesign of this blog was a magazine style that I liked less than what it replaced, so it went. Now the whole site shares one dark theme, every post has its own page, and there''s a resume to download.

One last detail: the blog has no admin page. Posts live in a file next to the code, and the database loads them each time it starts. Publishing this post was a pull request.'),
  ('After the move: small updates and two sneaky bugs',
   'The big move is done, so the last few days went into smaller things: making the site say what I actually do, and fixing two bugs that only showed up some of the time.

What you can see:

The About page has a new bio. The old one listed jQuery and AngularJS and said very little about my work. The new one covers my job, the cluster this site runs on and the projects I''m building now.

The Work page has an "In progress" section for Travel Map, Chin Up and Anime Notify. None of them is finished, and I''d rather say so than leave them out or let them pass as done.

The project images on that page are links now. Before, the biggest thing on each card did nothing when you clicked it. Each image goes to the same place as the first text link below it, so keyboards and screen readers skip the image instead of meeting every link twice.

The resume download is a new version that puts software engineering first. It''s still one page.

What you can''t see is the part I learned more from.

The deploy that cancelled itself. Twice, a change was merged but its deploy never finished. GitHub Actions lets you put runs in a group, so that a new one replaces an old one. A leftover test run for the same change started just after the merge, landed in the same group as the deploy, and cancelled it. The two kinds of run now have separate groups.

The port that was sometimes taken. The database tests failed now and then with "address already in use", with nothing else obviously using that port. Linux hands out ports 32768 to 60999 to outgoing connections, and I had picked 55432 for the test database, inside that range. Most of the time it was free. Sometimes it wasn''t. It now sits at 15432, and a test fails if anyone moves it back into that range.

Both bugs looked like bad luck, and running things again would have hidden them. A failure that comes and goes still has a cause.');
