<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" encoding="UTF-8" indent="yes"/>

  <xsl:template match="/workoutLog">
    <html lang="en">
      <head>
        <meta charset="UTF-8"/>
        <title>IronLog Workout Report</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #09090b; color: #ffffff; margin: 0; padding: 32px; line-height: 1.5; }
          .wrap { max-width: 900px; margin: 0 auto; }
          h1 { color: #d55b30; margin: 0 0 6px; letter-spacing: -0.02em; }
          .meta { color: #a1a1aa; font-size: 14px; margin-bottom: 24px; }
          .stats { display: flex; gap: 16px; margin-bottom: 28px; flex-wrap: wrap; }
          .stat { background: #161618; border: 1px solid #2a2a2f; border-top: 3px solid #b32a1e; border-radius: 12px; padding: 14px 18px; min-width: 150px; }
          .stat label { display: block; font-size: 12px; color: #a1a1aa; text-transform: uppercase; }
          .stat strong { font-size: 22px; color: #ffffff; }
          .workout { background: #161618; border: 1px solid #2a2a2f; border-radius: 14px; padding: 20px; margin-bottom: 18px; }
          .workout-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #2a2a2f; padding-bottom: 10px; margin-bottom: 12px; }
          .workout-head h2 { margin: 0; font-size: 18px; color: #ffffff; }
          .workout-head span { color: #a1a1aa; font-size: 13px; }
          h3 { font-size: 14px; color: #d55b30; margin: 14px 0 6px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; }
          th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid #240b06; }
          th { color: #a1a1aa; font-weight: 500; }
          .notes { color: #d4d4d8; font-size: 13px; font-style: italic; margin-top: 8px; }
        </style>
      </head>
      <body>
        <div class="wrap">
          <h1>IronLog Workout Report</h1>
          <div class="meta">
            Exported via XML + XSLT on <xsl:value-of select="@exportedAt"/> (Schema v<xsl:value-of select="@version"/>)
          </div>
          <div class="stats">
            <div class="stat">
              <label>Workouts</label>
              <strong><xsl:value-of select="metadata/totalWorkouts"/></strong>
            </div>
            <div class="stat">
              <label>Total Volume (<xsl:value-of select="metadata/unit"/>)</label>
              <strong><xsl:value-of select="metadata/totalVolume"/></strong>
            </div>
            <div class="stat">
              <label>Unit</label>
              <strong><xsl:value-of select="metadata/unit"/></strong>
            </div>
          </div>

          <xsl:for-each select="workouts/workout">
            <div class="workout">
              <div class="workout-head">
                <h2><xsl:value-of select="title"/></h2>
                <span>
                  <xsl:value-of select="date"/> ·
                  <xsl:value-of select="durationMinutes"/> min ·
                  <xsl:value-of select="totalVolume"/> <xsl:value-of select="/workoutLog/metadata/unit"/>
                </span>
              </div>
              <xsl:if test="string-length(notes) &gt; 0">
                <div class="notes"><xsl:value-of select="notes"/></div>
              </xsl:if>
              <xsl:for-each select="exercises/exercise">
                <h3>
                  <xsl:value-of select="@name"/>
                  <xsl:if test="@category"> (<xsl:value-of select="@category"/>)</xsl:if>
                </h3>
                <table>
                  <thead>
                    <tr>
                      <th>Set</th>
                      <th>Type</th>
                      <th>Weight</th>
                      <th>Reps</th>
                      <th>RPE</th>
                    </tr>
                  </thead>
                  <tbody>
                    <xsl:for-each select="set">
                      <tr>
                        <td><xsl:value-of select="@number"/></td>
                        <td><xsl:value-of select="@type"/></td>
                        <td><xsl:value-of select="@weight"/> <xsl:value-of select="/workoutLog/metadata/unit"/></td>
                        <td><xsl:value-of select="@reps"/></td>
                        <td><xsl:value-of select="@rpe"/></td>
                      </tr>
                    </xsl:for-each>
                  </tbody>
                </table>
              </xsl:for-each>
            </div>
          </xsl:for-each>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
