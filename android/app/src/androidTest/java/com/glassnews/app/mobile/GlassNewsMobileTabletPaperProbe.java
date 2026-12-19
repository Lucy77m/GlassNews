package com.glassnews.app.mobile;

/** Opt-in tablet proof: keep only bounded UI measurements; fail closed on the wrong tap target. */
final class GlassNewsMobileTabletPaperProbe {
    private GlassNewsMobileTabletPaperProbe() { }

    static final String INSTALL = """
        (() => {
          const slot='__gnA5TabletPaperProbe';
          if (Object.hasOwn(window,slot)) return false;
          const expectedId='paper-theme-ivory-carbon';
          const targetSelector='[data-testid="paper-theme-ivory-carbon"]';
          const knownPapers=['studio-white','ivory-carbon','newsprint-burgundy','stone-pine','charcoal-ink'];
          const allowedIds=[...knownPapers.map(s=>'paper-theme-'+s),'mobile-a5-feedback','mobile-settings-open-about',
            'mobile-settings-open-privacy','mobile-tab-settings','mobile-tab-library','mobile-tab-hot',
            'mobile-scroll-top','mobile-scroll-return','onboarding-skip'];
          const pointerKinds=['touch','mouse','pen'];
          const observed=['pointerdown','pointerup','pointercancel','click'];
          const events=[];
          let trustedClicks=0, blocked=0, dropped=0;
          const classify=e=>{
            const element=e instanceof Element?e:null;
            const action=element?.closest('button,a,[role="switch"]');
            if(!action)return element?'noControl':'noElement';
            return allowedIds.includes(action.dataset.testid)?action.dataset.testid:
              (action.getAttribute('aria-haspopup')==='dialog'?'otherDialogButton':'otherControl');
          };
          const n=x=>Number.isFinite(x)?Math.round(Math.max(-16384,Math.min(16384,x))*1000)/1000:null;
          const pressed=v=>v==='true'||v==='false'?v:'missing';
          const listener=e=>{
            const target=classify(e.target);
            const targetElement=document.querySelector(targetSelector);
            const actuallyExpected=target===expectedId && targetElement!==null && targetElement.contains(e.target);
            const denied=!e.isTrusted||!actuallyExpected;
            if(events.length<12) events.push({type:e.type,target,trusted:e.isTrusted,allowed:!denied,
              x:n(e.clientX),y:n(e.clientY),pointer:pointerKinds.includes(e.pointerType)?e.pointerType:'unknown'});
            else dropped++;
            if(denied) {
              blocked++;
              e.stopImmediatePropagation();
              e.preventDefault();
            } else if(e.type==='click') trustedClicks++;
          };
          const read=()=>{
            const items=document.querySelectorAll(targetSelector);
            const t=items[0], rect=t?.getBoundingClientRect();
            const tab=document.querySelector('[data-testid="adaptive-list-pane"]');
            const follow=t?.closest('.gn-mobile-card')?.querySelector('button[role="switch"]');
            const root=document.documentElement;
            const candidate=(getComputedStyle(root).getPropertyValue('--canvas')||'').trim().toLowerCase();
            const canvas=/^#[0-9a-f]{6}$/.test(candidate)?candidate:'other';
            return { targetCount:items.length,ariaPressed:pressed(t?.getAttribute('aria-pressed')),
              followSystemDark:pressed(follow?.getAttribute('aria-checked')),
              currentPaper:knownPapers.includes(root.dataset.paper)?root.dataset.paper:'other',canvas,
              inListPane:Boolean(t&&tab&&tab.contains(t)),modal:Boolean(document.querySelector('dialog[open]')),
              foreground:document.visibilityState==='visible',viewportWidth:n(innerWidth),viewportHeight:n(innerHeight),
              dpr:n(devicePixelRatio),listX:n(tab?.scrollLeft),listY:n(tab?.scrollTop),
              targetX:n(rect?.x),targetY:n(rect?.y),targetWidth:n(rect?.width),targetHeight:n(rect?.height),
              centerTarget:rect?classify(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)):'noElement',
              trustedClicks,blocked,dropped,events:events.slice()};
          };
          const dispose=()=>{
            for(const name of observed)window.removeEventListener(name,listener,true);
            delete window[slot];
          };
          Object.defineProperty(window,slot,{value:{read,dispose},configurable:true});
          for(const name of observed)window.addEventListener(name,listener,{capture:true,passive:false});
          return true;
        })()
        """;

    static final String READ = "window.__gnA5TabletPaperProbe?.read()??null";
    static final String DISPOSE = "window.__gnA5TabletPaperProbe?.dispose()??null";
}
