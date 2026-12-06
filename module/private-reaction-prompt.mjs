const escape=value=>foundry.utils.escapeHTML(String(value??''));
const icon=name=>'<i class="fa-solid fa-'+name+'" aria-hidden="true"></i>';

export function reactionOfferMarkup(title,{reactor,source,action,eventLabel,sourceLabel,test,opposingTest,tie,outcome,cost}){
    return `<div class="mv-private-prompt mv-reaction-offer">
        <div class="mv-reaction-hero">
            <span class="mv-reaction-emblem">${icon('shield')}</span>
            <div><h2>${escape(title)}</h2><p>${escape(reactor)}</p></div>
        </div>
        <section class="mv-reaction-event">
            <h3>${icon('burst')} ${escape(eventLabel)}</h3>
            <strong>${escape(action)}</strong>
            <p>${escape(sourceLabel)}: ${escape(source)}</p>
        </section>
        <section class="mv-reaction-resolution">
            <h3>${icon('dice-d20')} Teste contestado</h3>
            <div class="mv-reaction-contest">
                <div><strong>${escape(test)}</strong><small>Quem reage</small></div>
                <span>×</span>
                <div><strong>${escape(opposingTest)}</strong><small>${escape(sourceLabel)}</small></div>
            </div>
            <p>${escape(tie)}${tie&&outcome?' ':''}${escape(outcome)}</p>
        </section>
        <div class="mv-reaction-spend">${icon('bolt')} ${escape(cost)}</div>
    </div>`;
}
