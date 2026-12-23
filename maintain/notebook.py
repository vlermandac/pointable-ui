"""Generate the demo's synthetic photometry and embed the actual Matplotlib output."""
import base64
import inspect
import io
import json
import sys
import textwrap
from pathlib import Path

import matplotlib
matplotlib.use("Agg")


def light_curve():
    import numpy as np
    import matplotlib.pyplot as plt

    plt.style.use("dark_background")
    plt.rcParams.update({"figure.facecolor":"#101622","axes.facecolor":"#101622","font.size":12})
    t = np.arange(-24, 25, 2)
    flux = 100 - 6 * np.exp(-(t / 9)**2)
    fig, ax = plt.subplots(figsize=(7, 3))
    ax.fill_between(t, 93, flux, color="#1d304d")
    ax.plot(t, flux, "o-", color="#88bcff")
    ax.scatter(0, 94, s=80, color="#ff9438", zorder=3)
    ax.set(xlabel="Minutes", ylabel="Flux (%)",
           xlim=(-25, 25), ylim=(93, 101))
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="y", alpha=0.2)
    fig.tight_layout()


light_curve()
import matplotlib.pyplot as plt
minutes, brightness = plt.gca().lines[0].get_data()
image = io.BytesIO()
plt.savefig(image, format="png", dpi=155)
src = textwrap.dedent("".join(inspect.getsourcelines(light_curve)[0][1:]))
cells = []


def add(kind, key, source, **options):
    cells.append(dict(cell_type=kind, id=key, source=source, metadata={}, **options))


def figure():
    return dict(output_type="display_data", metadata={},
                data={"image/png":base64.b64encode(image.getvalue()).decode()})


add("markdown","curve","### Simulated light curve\n\nThe orange point marks the lowest brightness.\n\n![Brightness during transit](attachment:flux.png)",
    attachments={"flux.png":figure()["data"]})
add("code","plot",src+"plt.show()",execution_count=1,outputs=[figure()])
add("markdown","drop","### Transit depth\n\nWith a baseline of 100, the relative drop is $1 - F_{min}/100$.")
add("code","depth","drop = 1 - flux.min() / 100\nprint(f'{drop:.1%}')",execution_count=2,
    outputs=[dict(output_type="stream",name="stdout",text=f"{1-brightness.min()/100:.1%}\n")])
add("code","samples","from IPython.display import HTML\nrows = ''.join(f'<tr><td>{x}</td><td>{y:.2f}</td></tr>'\n                for x, y in zip(t[::6], flux[::6]))\nHTML('<table><thead><tr><th>Min</th><th>Flux (%)</th></tr></thead>'\n     + '<tbody>' + rows + '</tbody></table>')",execution_count=3,
    outputs=[dict(output_type="execute_result",metadata={},execution_count=3,
    data={"text/html":"<table><thead><tr><th>Min</th><th>Flux (%)</th></tr></thead><tbody>" +
          "".join(f"<tr><td>{int(x)}</td><td>{y:.2f}</td></tr>" for x,y in zip(minutes[::6], brightness[::6])) +
          "</tbody></table>"})])
Path(sys.argv[1]).write_text(json.dumps(dict(nbformat=4,nbformat_minor=5,cells=cells,
    metadata={"language_info":{"name":"python"}}),ensure_ascii=False))
