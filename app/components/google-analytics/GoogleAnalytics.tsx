import Script from 'next/script'
import WebVitals from './WebVitals'

interface Props {
    gaId: string;
}

export function GoogleAnalytics({ gaId }: Props) {
    return (
        <>
            <Script
                strategy="afterInteractive"
                src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`}
            />
            <Script
                id="google-analytics"
                strategy="afterInteractive"
                dangerouslySetInnerHTML={{
                    __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${gaId}');
            window.dispatchEvent(new Event('romanizedmm:analytics-ready'));
          `,
                }}
            />
            <WebVitals />
        </>
    )
}