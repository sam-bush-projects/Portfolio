import React, { useEffect } from "react";

const Privacy: React.FC = () => {
  // The router keeps the last page's scroll position, and both links to this
  // page are at the bottom.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <main id="privacy" className="bg-overlay">
      <h1 className="lg-heading">Privacy</h1>
      <section className="bio">
        <p>
          This site uses Google Analytics, but only if you accept it. Until
          then, nothing is sent to Google.
        </p>
        <h2 className="text-secondary">What Google Analytics records</h2>
        <p>
          If you accept, it tells me which pages people read, how they got here,
          roughly where they are (city and country), and their browser, device
          and screen size. It also records scrolling to the end of a page,
          clicks on links to other sites and file downloads, such as my resume.
          Google uses your IP address to work out the location. I don't use it
          for ads: Google signals and ad personalization are switched off.
        </p>
        <p>
          Google explains what it does with the data in{" "}
          <a href="https://policies.google.com/technologies/partner-sites">
            How Google uses information from sites or apps that use our services
          </a>
          .
        </p>
        <h2 className="text-secondary">Cookies</h2>
        <ul>
          <li>
            <code>_ga</code> tells one visitor from another. Set by Google
            Analytics if you accept; lasts up to two years.
          </li>
          <li>
            <code>_ga_&lt;ID&gt;</code> keeps track of your visit. Set by Google
            Analytics if you accept; lasts up to two years.
          </li>
          <li>
            <code>cf_clearance</code> is set by Cloudflare, which protects this
            site from bots. It remembers that your browser passed a check, and
            it isn't used for analytics. This site can't delete it.
          </li>
        </ul>
        <p>
          Your choice is kept in your browser's local storage for six months,
          then I ask again.
        </p>
        <h2 className="text-secondary">Page counts without cookies</h2>
        <p>
          Cloudflare also counts page views for me. It does that without
          cookies, so it runs whatever you choose.
        </p>
        <h2 className="text-secondary">Changing your mind</h2>
        <p>
          Press “Cookie settings” at the bottom of any page and choose again. If
          you decline, the site deletes the Google Analytics cookies and stops
          loading Google Analytics.
        </p>
      </section>
    </main>
  );
};

export default Privacy;
